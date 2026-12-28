"""Cricsheet's IPL file as three tidy tables: matches, overs and balls."""

import json
import zipfile
from pathlib import Path
from typing import Any

import pandas as pd

from overclock_ml.paths import CRICSHEET, REFERENCE

NOT_A_WICKET = {"retired hurt", "retired not out"}

# Indian Standard Time, which IPL schedules follow even when played abroad.
IST = "Asia/Kolkata"


def scheduled_start(season: int, afternoon: bool) -> str:
    """Usual IPL start times. Matches moved half an hour earlier from 2020."""
    if season >= 2020:
        return "15:30" if afternoon else "19:30"
    return "16:00" if afternoon else "20:00"


def parse(cricsheet_id: str, data: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    info, outcome = data["info"], data["info"]["outcome"]
    people = info["registry"]["people"]
    innings = [i for i in data["innings"] if not i.get("super_over")]
    match = {
        "match_id": cricsheet_id,
        "date": info["dates"][0],
        "season": int(info["dates"][0][:4]),
        "number": info.get("event", {}).get("match_number"),
        "venue": info["venue"],
        "team_1": info["teams"][0],
        "team_2": info["teams"][1],
        "winner": outcome.get("winner"),
        "tied": outcome.get("result") == "tie",
        "rain_rule": outcome.get("method") is not None,
        "no_result": outcome.get("result") == "no result",
    }
    balls = []
    for number, one in enumerate(innings, start=1):
        target = one.get("target", {})
        for over in one.get("overs", []):
            for i, ball in enumerate(over["deliveries"], start=1):
                extras = ball.get("extras", {})
                balls.append(
                    {
                        "match_id": cricsheet_id,
                        "innings": number,
                        "over": over["over"] + 1,
                        "ball": i,
                        "batting": one["team"],
                        "target": target.get("runs"),
                        "target_overs": target.get("overs"),
                        "bowler": ball["bowler"],
                        "bowler_id": people[ball["bowler"]],
                        "runs": ball["runs"]["total"],
                        "boundary": ball["runs"]["batter"] in (4, 6)
                        and not ball["runs"].get("non_boundary", False),
                        "legal": "wides" not in extras and "noballs" not in extras,
                        "wickets": sum(
                            w["kind"] not in NOT_A_WICKET for w in ball.get("wickets", [])
                        ),
                        "review": "review" in ball,
                    }
                )
    return match, balls


def add_start_times(matches: pd.DataFrame) -> pd.DataFrame:
    """Cricsheet has no start times. On a day with several numbered matches, the lowest-numbered
    one is taken as the afternoon game and the rest as evening games; so is a day's only match."""
    m = matches.copy()
    numbered = m[m["number"].notna()]
    per_day = numbered.groupby("date")["number"].agg(["min", "size"])
    first = m["date"].map(per_day["min"])
    m["afternoon"] = (m["date"].map(per_day["size"]).fillna(1) > 1) & (m["number"] == first)
    clock = [scheduled_start(s, a) for s, a in zip(m["season"], m["afternoon"], strict=True)]
    local = pd.to_datetime(m["date"] + " " + pd.Series(clock, index=m.index))
    m["start_utc"] = local.dt.tz_localize(IST).dt.tz_convert("UTC")
    return m


def overs_from(balls: pd.DataFrame) -> pd.DataFrame:
    overs = balls.groupby(["match_id", "innings", "over"], as_index=False).agg(
        batting=("batting", "first"),
        target=("target", "first"),
        target_overs=("target_overs", "first"),
        bowler=("bowler", "first"),
        bowler_id=("bowler_id", "first"),
        bowlers=("bowler_id", "nunique"),
        runs=("runs", "sum"),
        wickets=("wickets", "sum"),
        legal_balls=("legal", "sum"),
        balls=("ball", "size"),
        boundaries=("boundary", "sum"),
        reviews=("review", "sum"),
    )
    innings = overs.groupby(["match_id", "innings"])
    overs["runs_before"] = innings["runs"].cumsum() - overs["runs"]
    overs["wickets_before"] = innings["wickets"].cumsum() - overs["wickets"]
    return overs


def bowler_types() -> pd.DataFrame:
    """Hand-made labels, because Cricsheet does not say who bowls pace and who bowls spin."""
    return pd.read_csv(REFERENCE / "bowler_types.csv", comment="#")


def load(path: Path = CRICSHEET) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    matches, balls = [], []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if name.endswith(".json"):
                match, rows = parse(Path(name).stem, json.loads(archive.read(name)))
                matches.append(match)
                balls.extend(rows)
    m = add_start_times(pd.DataFrame(matches)).sort_values(["start_utc", "match_id"])
    b = pd.DataFrame(balls)
    overs = overs_from(b).merge(bowler_types()[["bowler_id", "type"]], how="left", on="bowler_id")
    return m.reset_index(drop=True), overs, b
