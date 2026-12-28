"""Real match replays and the Insights figures. Quick to run: it trains only the win models."""

import json
import math
from typing import Any

import numpy as np
import pandas as pd
from overclock.db import InningsRow, MatchRow, engine
from overclock.rules import load_rules
from overclock.schemas import Insights, Match
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from overclock_ml import over_times
from overclock_ml.evaluate import (
    SEED,
    Predict,
    chase_columns,
    first_innings_columns,
    logistic_for,
)
from overclock_ml.features import build, chase_states, first_innings_states
from overclock_ml.paths import SITE_DATA, TABLES, write
from overclock_ml.scenario import slug

REPLAYS = 6
RECENT_SEASONS = 4
FEWEST_OVERS = 50  # an average of fewer overs than this is not shown
RESAMPLES = 30
Times = dict[tuple[str, int], InningsRow]


def win_ranges(train: pd.DataFrame, test: pd.DataFrame, predict: Predict) -> pd.DataFrame:
    """Middle estimate, and the middle 80% of answers when the past matches are redrawn."""
    rng = np.random.default_rng(SEED)
    groups = {m: g for m, g in train.groupby("match_id")}
    names = list(groups)
    draws = [
        predict(
            pd.concat([groups[names[i]] for i in rng.integers(0, len(names), len(names))]), test
        )
        for _ in range(RESAMPLES)
    ]
    mid = predict(train, test)
    low, high = np.percentile(draws, [10, 90], axis=0)
    return pd.DataFrame(
        {"low": np.minimum(low, mid), "mid": mid, "high": np.maximum(high, mid)}, index=test.index
    )


def win_table(matches: pd.DataFrame, o: pd.DataFrame, season: int) -> dict[Any, dict[str, float]]:
    """(match, innings, overs done) to the bowling side's win chance, from earlier seasons."""
    out: dict[Any, dict[str, float]] = {}
    for innings, states, columns in (
        (1, first_innings_states(matches, o), first_innings_columns),
        (2, chase_states(matches, o), chase_columns),
    ):
        past, now = states[states["season"] < season], states[states["season"] == season]
        found = win_ranges(past, now, logistic_for(columns))
        for r, p in zip(now.itertuples(), found.itertuples(), strict=True):
            out[(r.match_id, innings, r.over - 1)] = {
                "low": round(p.low, 3),
                "mid": round(p.mid, 3),
                "high": round(p.high, 3),
            }
    return out


def timed_innings(session: Session) -> Times:
    rows = session.scalars(select(InningsRow).join(MatchRow).where(InningsRow.complete))
    return {(r.match.cricsheet_id, r.number): r for r in rows if r.match.cricsheet_id}


def penalty_risk(
    elapsed: float, done: int, rested: float, allowance: int, pace: tuple[float, float] | None
) -> dict[str, float] | None:
    """Chance the 20th over starts late. Before the 19th is done it needs a tested speed model."""
    rules = load_rules()
    limit = rules.innings.play_seconds + rules.innings.timeout_seconds + allowance
    if rules.cutoff.test == "end_of_20th":
        limit -= rules.innings.seconds_per_over_lost
    left = 19 - done
    if left <= 0:
        late = float(elapsed > limit)
        return {"low": late, "mid": late, "high": late}
    if pace is None:
        return None
    mean, sd = pace
    rest = max(0.0, rules.innings.timeout_seconds - rested)

    def risk(seconds: float) -> float:
        z = (limit - elapsed - rest - left * seconds) / (sd * math.sqrt(left))
        return round(0.5 * math.erfc(z / math.sqrt(2)), 3)

    doubt = 1.28 * sd / math.sqrt(20)
    return {"low": risk(mean - doubt), "mid": risk(mean), "high": risk(mean + doubt)}


def replay(
    match: Any,
    o: pd.DataFrame,
    balls: pd.DataFrame,
    wins: dict[Any, dict[str, float]],
    times: Times,
    pace: tuple[float, float] | None,
) -> Match | None:
    mine = o[o["match_id"] == match.match_id]
    if set(mine["innings"]) != {1, 2}:
        return None
    innings_out = []
    for number in (1, 2):
        overs = mine[mine["innings"] == number].sort_values("over")
        batting = overs["batting"].iloc[0]
        row = times.get((match.match_id, number))
        # Times are used only when every over of the innings has one.
        timed = row.overs if row and len(row.overs) == len(overs) else None
        known = overs.drop_duplicates("bowler_id")
        rested = 0
        out = []
        for i, r in enumerate(overs.itertuples()):
            if r.over < len(overs):
                win = wins.get((match.match_id, number, r.over))
            elif number == 1:
                # The first innings is over: the bowling side is now the one chasing.
                p = wins.get((match.match_id, 2, 0))
                win = p and {
                    "low": round(1 - p["high"], 3),
                    "mid": round(1 - p["mid"], 3),
                    "high": round(1 - p["low"], 3),
                }
            else:
                won = float(match.winner != batting)
                win = {"low": won, "mid": won, "high": won}
            if win is None:
                return None
            start = end = risk = None
            delays = []
            if timed and row:
                t = timed[i]
                start, end = t.start_seconds, t.end_seconds
                delays = [{"type": d.type, "seconds": d.seconds} for d in t.delays]
                rested += sum(d.seconds for d in t.delays if d.type == "timeout")
                at = start if r.over == 20 else end
                risk = penalty_risk(at, r.over, rested, row.allowance_seconds, pace)
            b = balls[
                (balls["match_id"] == match.match_id)
                & (balls["innings"] == number)
                & (balls["over"] == r.over)
            ]
            out.append(
                {
                    "over": r.over,
                    "bowler_id": slug(r.bowler),
                    "start_seconds": start,
                    "end_seconds": end,
                    "runs": r.runs,
                    "wickets": r.wickets,
                    "delays": delays,
                    "balls": [
                        {"runs": int(x.runs), "wicket": bool(x.wickets)} for x in b.itertuples()
                    ],
                    "penalty_risk": risk,
                    "win_probability": win,
                }
            )
        teams = {match.team_1, match.team_2}
        innings_out.append(
            {
                "number": number,
                "batting_team": batting,
                "bowling_team": (teams - {batting}).pop(),
                "scheduled_overs": 20,
                "allowance_seconds": row.allowance_seconds if timed and row else 0,
                "target": int(overs["target"].iloc[0]) if number == 2 else None,
                "bowlers": [
                    {"id": slug(b.bowler), "name": b.bowler, "type": b.type}
                    for b in known.astype({"type": object}).where(known.notna(), None).itertuples()
                ],
                "overs": out,
            }
        )
    first, second = (i["batting_team"] for i in innings_out)
    return Match.model_validate_json(
        json.dumps(
            {
                "schema_version": 1,
                "is_sample": False,
                "id": f"{slug(first)}-v-{slug(second)}-{match.date}",
                "title": f"{first} v {second}, {match.date}",
                "venue": match.venue,
                "innings": innings_out,
            }
        )
    )


def choose(matches: pd.DataFrame, wins: dict[Any, dict[str, float]], times: Times) -> list[str]:
    """The last season's final, the match used on the Decide page, every timed match, then the
    chases whose win chance swung most."""
    ok = matches[
        (matches["season"] == matches["season"].max())
        & ~matches["rain_rule"]
        & ~matches["no_result"]
        & ~matches["tied"]
    ]
    picked = [ok.iloc[-1]["match_id"]]
    decide = {p.stem for p in (SITE_DATA / "scenarios").glob("*.json")}
    for m in ok.itertuples():
        if {f"{slug(t)}-{m.date}" for t in (m.team_1, m.team_2)} & decide:
            picked.append(m.match_id)
    picked += [m for m, _ in times if m in set(ok["match_id"])]
    swing = {}
    for m in ok["match_id"]:
        line = [wins[(m, 2, n)]["mid"] for n in range(20) if (m, 2, n) in wins]
        swing[m] = float(np.abs(np.diff(line)).sum())
    picked += sorted(swing, key=lambda m: -swing[m])
    unique = list(dict.fromkeys(picked))
    return unique[: max(REPLAYS, 2 + len({m for m, _ in times}))]


def mean_range(d: pd.DataFrame, column: str = "runs") -> dict[str, Any] | None:
    """Average with its 95% range. Overs of one match are alike, so matches are the unit."""
    if len(d) < FEWEST_OVERS:
        return None
    mean = float(d[column].mean())
    miss = (d[column] - mean).groupby(d["match_id"]).sum()
    error = float(np.sqrt((miss**2).sum())) / len(d)
    return {
        "mean": round(mean, 2),
        "low": round(mean - 1.96 * error, 2),
        "high": round(mean + 1.96 * error, 2),
        "overs": len(d),
    }


DEW_LEVELS = (
    (0.0, 0.15, "Dry"),
    (0.15, 0.45, "Light"),
    (0.45, 0.75, "Damp"),
    (0.75, 1.01, "Heavy"),
)


def time_groups(t: pd.DataFrame) -> dict[str, Any]:
    phase = np.select([t["powerplay"] == 1, t["death"] == 1], ["Overs 1 to 6", "Overs 17 to 20"])
    labels = {
        "type": pd.Series(np.select([t["is_pace"] == 1, t["is_spin"] == 1], ["Pace", "Spin"], "")),
        "phase": pd.Series(np.where(phase == "0", "Overs 7 to 16", phase)),
        "wickets": pd.Series(np.where(t["wickets"] > 0, "A wicket fell", "No wicket")),
        "reviews": pd.Series(np.where(t["reviews"] > 0, "A review", "No review")),
    }
    order = ["Pace", "Spin", "Overs 1 to 6", "Overs 7 to 16", "Overs 17 to 20"]
    order += ["No wicket", "A wicket fell", "No review", "A review"]
    seconds = t["seconds"].reset_index(drop=True)
    out: dict[str, Any] = {"innings": int(t["innings_id"].nunique()), "overs": len(t)}
    for name, label in labels.items():
        out[name] = [
            {
                "label": k,
                "mean": round(float(s.mean()), 1),
                "low": round(float(s.quantile(0.1)), 1),
                "high": round(float(s.quantile(0.9)), 1),
                "overs": len(s),
            }
            for k in order
            if len(s := seconds[label == k])
        ]
    return out


def insights(matches: pd.DataFrame, o: pd.DataFrame, timed: pd.DataFrame) -> Insights:
    last = int(o["season"].max())
    full = o[(o["legal_balls"] == 6) & ~o["rain_rule"]]
    recent = full[(full["season"] > last - RECENT_SEASONS) & full["type"].notna()]
    night = recent[~recent["afternoon"]]
    enough = len(timed) > 0 and timed["innings_id"].nunique() >= over_times.INNINGS_NEEDED
    kinds = ("pace", "spin")
    return Insights.model_validate_json(
        json.dumps(
            {
                "schema_version": 1,
                "is_sample": False,
                "first_season": last - RECENT_SEASONS + 1,
                "last_season": last,
                "matches": int(recent["match_id"].nunique()),
                "overs": len(recent),
                "night_matches": int(night["match_id"].nunique()),
                "by_over": [
                    {
                        "over": int(n),
                        **{k: mean_range(g[g["type"] == k]) for k in kinds},
                        "spin_share": round(float((g["type"] == "spin").mean()), 3),
                    }
                    for n, g in recent.groupby("over")
                ],
                "by_dew": [
                    {
                        "label": label,
                        **{
                            k: mean_range(
                                night[
                                    (night["dew"] >= low)
                                    & (night["dew"] < high)
                                    & (night["type"] == k)
                                ]
                            )
                            for k in kinds
                        },
                    }
                    for low, high, label in DEW_LEVELS
                ],
                "by_season": [
                    {"season": int(s), "runs": mean_range(g)} for s, g in full.groupby("season")
                ],
                "times": time_groups(timed) if enough else None,
            }
        )
    )


def publish(
    matches: pd.DataFrame, o: pd.DataFrame, timed: pd.DataFrame, speed: over_times.Speed | None
) -> None:
    write("insights.json", insights(matches, o, timed).model_dump())
    wins = win_table(matches, o, int(matches["season"].max()))
    pace = (float(timed["seconds"].mean()), speed.sd) if speed else None
    balls = pd.read_parquet(TABLES / "balls.parquet")

    def save(times: Times) -> None:
        done = []
        for match_id in choose(matches, wins, times):
            row = next(matches[matches["match_id"] == match_id].itertuples())
            m = replay(row, o, balls, wins, times, pace)
            if m:
                done.append(m)
        for old in (SITE_DATA / "matches").glob("*.json"):
            if not old.stem.startswith("sample"):
                old.unlink()
        for m in done:
            write(f"matches/{m.id}.json", m.model_dump(exclude_none=False))

    db = engine()
    try:
        if db is not None:
            with Session(db) as session:
                save(timed_innings(session))
            return
    except OperationalError:
        print("The database is off, so replays have no over times.")
    save({})


def main() -> None:
    matches = pd.read_parquet(TABLES / "matches.parquet")
    o = build(matches, pd.read_parquet(TABLES / "overs.parquet"))
    timed = over_times.load()
    publish(matches, o, timed, over_times.check(timed))
    print("Now run `npm run data:sample` in web/ to list the replays in the manifest.")


if __name__ == "__main__":
    main()
