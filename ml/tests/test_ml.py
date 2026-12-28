"""The rules that keep the results honest: no peeking ahead, and no answer without data."""

from types import SimpleNamespace
from typing import Any

import numpy as np
import pandas as pd
import pytest

from overclock_ml import over_times
from overclock_ml.backtest import TUNING_SEASONS
from overclock_ml.dew import spin_dew_effect
from overclock_ml.evaluate import FIRST_TEST_SEASON, by_match, by_season, calibration, gain_range
from overclock_ml.features import build
from overclock_ml.publish import mean_range, penalty_risk, replay
from overclock_ml.tables import add_start_times, overs_from, parse
from overclock_ml.weather import dew_estimate, locate

RNG = np.random.default_rng(1)


def fake_matches(n: int = 60) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "match_id": [f"m{i:03}" for i in range(n)],
            "season": [2016 + i // 15 for i in range(n)],
            "venue": [f"v{i % 4}" for i in range(n)],
            "afternoon": False,
            "rain_rule": False,
            "start_utc": pd.date_range("2016-04-01 14:30", periods=n, tz="UTC"),
        }
    )


def fake_overs(matches: pd.DataFrame, spin_in_dew: float = 0.0) -> pd.DataFrame:
    n = len(matches) * 40
    o = pd.DataFrame(
        {
            "match_id": np.repeat(matches["match_id"].to_numpy(), 40),
            "innings": np.tile(np.repeat([1, 2], 20), len(matches)),
            "over": np.tile(np.arange(1, 21), len(matches) * 2),
            "target": 170.0,
            "target_overs": 20.0,
            "legal_balls": 6,
            "wickets": RNG.poisson(0.3, n),
            "wickets_before": RNG.integers(0, 6, n),
            "runs_before": 50,
            "dew": np.repeat(RNG.random(len(matches)), 40),
        }
    )
    o["type"] = RNG.choice(["pace", "spin"], n)
    o["bowler_id"] = o["type"] + RNG.integers(0, 5, n).astype(str)
    o["runs"] = RNG.normal(8, 2, n) + spin_in_dew * o["dew"] * (o["type"] == "spin")
    return o


def test_features_never_use_the_match_itself_or_later_ones() -> None:
    matches = fake_matches()
    overs = fake_overs(matches)
    before = build(matches, overs)
    changed = overs.copy()
    changed.loc[changed["match_id"] >= "m040", ["runs", "wickets"]] = 30
    after = build(matches, changed)
    known = ["usual_runs", "usual_wickets", "venue_runs", "bowler_runs", "bowler_wickets"]
    same = before["match_id"] <= "m040"
    pd.testing.assert_frame_equal(before.loc[same, known], after.loc[same, known])
    assert not before.loc[~same, known].equals(after.loc[~same, known])


def test_splits_keep_matches_whole_and_seasons_in_order() -> None:
    o = build(fake_matches(), fake_overs(fake_matches()))
    for train, test in by_match(o):
        assert not set(o["match_id"].iloc[train]) & set(o["match_id"].iloc[test])
    for train, test in by_season(o):
        assert o["season"].iloc[train].max() < o["season"].iloc[test].min()
    assert max(TUNING_SEASONS) < FIRST_TEST_SEASON


@pytest.mark.parametrize("true", [0.0, 2.0])
@pytest.mark.parametrize("within_ground", [False, True])
def test_dew_check_finds_an_effect_only_when_there_is_one(true: float, within_ground: bool) -> None:
    matches = fake_matches(200)
    found = spin_dew_effect(build(matches, fake_overs(matches, true)), within_ground)
    # Four standard errors: a 95% range alone would fail by chance one time in 20.
    error = (found["high"] - found["low"]) / 3.92
    assert abs(found["runs"] - true) < 4 * error
    assert error < 0.3


def test_gain_is_zero_against_itself_and_calibration_adds_up() -> None:
    loss = pd.Series(RNG.random(100))
    assert gain_range(loss, loss, pd.Series(np.arange(100) // 5)) == (0, 0)
    p = pd.Series([0.1, 0.1, 0.9, 1.0, np.nan])
    table = calibration(p, pd.Series([0, 1, 1, 1, 1]))
    assert [b["states"] for b in table] == [2, 2]
    assert table[0]["actual"] == 0.5


def timed_overs(innings: int, gap: float) -> pd.DataFrame:
    n = innings * 20
    spin = RNG.integers(0, 2, n)
    o = pd.DataFrame({"innings_id": np.repeat(np.arange(innings), 20), "is_spin": spin})
    o["match_id"] = o["innings_id"] // 2
    o["is_pace"] = 1 - spin
    for c in ("powerplay", "death", "wickets", "reviews"):
        o[c] = RNG.integers(0, 2, n)
    o["seconds"] = 250 - gap * spin + 70 * o["wickets"] + RNG.normal(0, 15, n)
    return o


def test_over_times_give_no_answer_until_there_are_enough_innings() -> None:
    assert over_times.check(pd.DataFrame()) is None
    assert over_times.check(timed_overs(over_times.INNINGS_NEEDED - 1, 40)) is None


def test_over_times_pick_the_model_that_does_best_on_unseen_matches() -> None:
    speed = over_times.check(timed_overs(30, 40))
    assert speed and speed.model == "ridge"
    assert speed.error_seconds < 0.6 * speed.baseline_error_seconds
    assert speed.sd == pytest.approx(15, abs=2)


def test_parsing_one_match() -> None:
    def ball(**extra: object) -> dict[str, object]:
        return {"bowler": "A", "runs": {"total": 1, "batter": 1}, **extra}

    data = {
        "info": {
            "dates": ["2024-04-07"],
            "event": {"match_number": 20},
            "venue": "Wankhede Stadium, Mumbai",
            "teams": ["X", "Y"],
            "outcome": {"winner": "X"},
            "registry": {"people": {"A": "a1"}},
        },
        "innings": [
            {
                "team": "X",
                "overs": [
                    {
                        "over": 0,
                        "deliveries": [
                            ball(extras={"wides": 1}),
                            ball(wickets=[{"kind": "bowled"}]),
                            ball(wickets=[{"kind": "retired hurt"}]),
                        ],
                    },
                    {"over": 1, "deliveries": [ball()]},
                ],
            },
            {"team": "Y", "super_over": True, "overs": []},
        ],
    }
    match, balls = parse("1", data)
    overs = overs_from(pd.DataFrame(balls))
    assert overs["wickets"].tolist() == [1, 0]
    assert overs["legal_balls"].tolist() == [2, 1]
    assert overs["runs_before"].tolist() == [0, 3]
    # A day's only match is taken as an evening game: 19:30 in India is 14:00 UTC.
    assert add_start_times(pd.DataFrame([match]))["start_utc"][0].strftime("%H:%M") == "14:00"


def test_dew_and_places() -> None:
    air, dew_point = pd.Series([25.0, 25.0, 25.0]), pd.Series([24.0, 19.0, 5.0])
    assert dew_estimate(air, dew_point).tolist() == [1, 0.5, 0]
    assert locate(pd.Series(["Wankhede Stadium, Mumbai"]))["lat"][0] == pytest.approx(18.9, abs=0.1)
    with pytest.raises(ValueError, match="matches 0 rows"):
        locate(pd.Series(["Nowhere Oval"]))


def test_penalty_risk_is_a_fact_after_19_overs_and_silent_without_a_model() -> None:
    limit = 90 * 60
    assert penalty_risk(limit, 19, 300, 0, None) == {"low": 0, "mid": 0, "high": 0}
    assert penalty_risk(limit + 1, 20, 300, 0, None) == {"low": 1, "mid": 1, "high": 1}
    assert penalty_risk(limit + 1, 20, 300, 60, None) == {"low": 0, "mid": 0, "high": 0}
    assert penalty_risk(1000, 5, 0, 0, None) is None
    early, late = (penalty_risk(t, 10, 150, 0, (255, 40)) for t in (2400, 3000))
    assert early and late and early["mid"] < late["mid"]
    assert late["low"] <= late["mid"] <= late["high"]


def test_an_average_of_few_overs_is_not_shown() -> None:
    d = pd.DataFrame({"runs": [6, 10] * 30, "match_id": np.repeat(range(10), 6)})
    assert mean_range(d.head(49)) is None
    found = mean_range(d)
    assert found and found["mean"] == 8 and found["overs"] == 60


def test_replay_has_a_clock_only_where_every_over_was_timed() -> None:
    n = range(1, 21)
    o = pd.concat(
        pd.DataFrame(
            {"match_id": "m", "innings": i, "over": n, "batting": bat, "runs": 6, "wickets": 0}
        ).assign(
            bowler=["A", "B"] * 10, bowler_id=["a", "b"] * 10, type=["pace", None] * 10, target=121
        )
        for i, bat in ((1, "X"), (2, "Y"))
    )
    balls = o.loc[o.index.repeat(6)].assign(runs=1)
    half = {"low": 0.4, "mid": 0.5, "high": 0.6}
    wins = {("m", i, k): half for i in (1, 2) for k in range(20)}
    match: Any = SimpleNamespace(
        match_id="m", team_1="X", team_2="Y", winner="X", date="2026-01-01", venue="V"
    )

    def tagged(overs: int) -> Any:
        rest = [SimpleNamespace(type="timeout", seconds=300)]
        return SimpleNamespace(
            allowance_seconds=0,
            overs=[
                SimpleNamespace(
                    start_seconds=k * 280, end_seconds=k * 280 + 270, delays=rest if k == 6 else []
                )
                for k in range(overs)
            ],
        )

    m = replay(match, o, balls, wins, {("m", 1): tagged(20), ("m", 2): tagged(19)}, None)
    assert m is not None and not m.is_sample
    first, second = m.innings
    assert first.overs[5].end_seconds == 5 * 280 + 270
    assert first.overs[5].penalty_risk is None
    last = first.overs[-1].penalty_risk
    assert last is not None and last.mid == 0
    assert all(x.start_seconds is None and x.penalty_risk is None for x in second.overs)
    assert second.overs[-1].win_probability.mid == 1
    assert [b.type for b in second.bowlers] == ["pace", None]
