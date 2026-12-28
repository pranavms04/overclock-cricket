"""Step 3: test every model, then write what the site shows. Poor results are written too."""

import json
import os
from typing import Any

import mlflow
import pandas as pd
from overclock.db import ModelRunRow, engine
from overclock.rules import load_rules
from overclock.schemas import Results, Scenario
from overclock.simulate import forecast
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from overclock_ml import backtest, over_times
from overclock_ml.dew import spin_dew_effect
from overclock_ml.evaluate import (
    FIRST_TEST_SEASON,
    TREES,
    calibration,
    chase_candidates,
    first_innings_candidates,
    over_candidates,
    poisson_loss,
    score,
    squared,
)
from overclock_ml.features import build, chase_states, first_innings_states
from overclock_ml.paths import MLRUNS, SITE_DATA, TABLES, write
from overclock_ml.publish import publish
from overclock_ml.scenario import fit, freeze


def score_rows(question: str, rows: list[dict[str, Any]], loss: str) -> list[dict[str, Any]]:
    out = []
    for r in rows:
        gain = None
        if f"{loss}_gain" in r:
            low, high = r[f"{loss}_gain_range"]
            gain = {
                "low": round(low, 1),
                "mid": round(r[f"{loss}_gain"], 1),
                "high": round(high, 1),
            }
        out.append(
            {
                "question": question,
                "split": r["split"],
                "model": r["model"],
                "rows": r["overs"],
                "matches": r["matches"],
                "error": round(r[loss], 4),
                "gain": gain,
            }
        )
    return out


def bins(p: pd.Series, y: pd.Series, count: int) -> list[dict[str, Any]]:
    return [
        {
            "predicted": round(b["predicted"], 3),
            "actual": round(b["actual"], 3),
            "count": int(b["states"]),
        }
        for b in calibration(p, y, count)
    ]


# Well-known close finishes, one per season, chosen by hand: match and the end of its title.
# All were played after the seasons that the simulator's settings were tuned on.
FAMOUS = {
    "1473511": "2025 final",
    "1426274": "2024-04-21",
    "1359489": "2023-04-10",
    "1304112": "2022-05-18",
    "1216527": "2020-09-27",
    "1181768": "2019 final",
}


def famous_chases(o: pd.DataFrame, settings: tuple[float, float]) -> list[Scenario]:
    """Rates come from the seasons before each match."""
    out = []
    for match_id, when in FAMOUS.items():
        season = int(o.loc[o["match_id"] == match_id, "season"].iloc[0])
        models = fit(o[(o["season"] < season) & o["usable"]])
        s = freeze(o, match_id, backtest.AFTER, models, when)
        if s is None:
            raise ValueError(f"match {match_id} cannot be frozen after {backtest.AFTER} overs")
        out.append(backtest.tuned(s, *settings))
    return out


def write_scenarios(o: pd.DataFrame, chases: pd.DataFrame, settings: tuple[float, float]) -> None:
    latest = pick_chase(o, chases, settings)
    found = [*([latest] if latest else []), *famous_chases(o, settings)]
    for old in (SITE_DATA / "scenarios").glob("*.json"):
        if not old.stem.startswith("sample"):
            old.unlink()
    for s in found:
        data = s.model_dump()
        for b in data["bowlers"]:
            b["runs"]["mean"] = round(b["runs"]["mean"], 2)
        write(f"scenarios/{s.id}.json", data)


def pick_chase(
    o: pd.DataFrame, chases: pd.DataFrame, settings: tuple[float, float]
) -> Scenario | None:
    """The latest season's most evenly balanced night chase that leaves a real choice between
    pace and spin. Rates come from earlier seasons only."""
    season = int(o["season"].max())
    models = fit(o[(o["season"] < season) & o["usable"]])
    states = chases[
        (chases["over"] == backtest.AFTER + 1) & (chases["season"] == season) & ~chases["afternoon"]
    ]
    best: tuple[float, Scenario] | None = None
    for match_id in states["match_id"]:
        s = freeze(o, match_id, backtest.AFTER, models)
        if s is None:
            continue
        s = backtest.tuned(s, *settings)
        spin_left = sum(4 - b.overs_bowled for b in s.bowlers if b.type == "spin")
        options = forecast(s, load_rules())
        kinds = {b.type for b in s.bowlers if b.id in {x.id for x in options}}
        if spin_left < 3 or len(options) < 3 or len(kinds) < 2:
            continue
        gap = abs(options[0].win_probability.mid - 0.5)
        if best is None or gap < best[0]:
            best = (gap, s)
    return best[1] if best else None


def record(results: Results, settings: dict[str, Any]) -> None:
    MLRUNS.mkdir(parents=True, exist_ok=True)
    mlflow.set_tracking_uri(f"sqlite:///{MLRUNS / 'mlflow.db'}")
    mlflow.set_experiment("overclock")
    metrics = {f"{s.question}_{s.split}_{s.model}": s.error for s in results.scores}
    metrics["simulator"] = results.simulator.error
    with mlflow.start_run():
        mlflow.log_params(settings)
        mlflow.log_metrics(metrics)
    db = engine()
    if db is None:
        return
    try:
        with Session(db) as session, session.begin():
            session.add(
                ModelRunRow(model="all", is_sample=False, settings=settings, metrics=metrics)
            )
    except OperationalError:
        print("The database is off, so this run is recorded in MLflow only.")


def main() -> None:
    os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
    matches = pd.read_parquet(TABLES / "matches.parquet")
    o = build(matches, pd.read_parquet(TABLES / "overs.parquet"))
    chases = chase_states(matches, o)
    usable = o[o["usable"]].reset_index(drop=True)

    scores: list[dict[str, Any]] = []
    for question, target, loss in (
        ("runs", "full_runs", squared),
        ("wickets", "wickets", poisson_loss),
    ):
        rows, _ = score(usable, target, over_candidates(target), {"e": loss}, "recent_average")
        scores += score_rows(question, rows, "e")
    rows, kept = score(chases, "defended", chase_candidates(), {"e": squared}, "simple_average")
    scores += score_rows("chase", rows, "e")

    first = first_innings_states(matches, o)
    rows, _ = score(first, "defended", first_innings_candidates(), {"e": squared}, "simple_average")
    scores += score_rows("first_innings", rows, "e")

    settings, _ = backtest.tune(o, chases)
    played = backtest.run(o, chases, settings)
    p, y = played["p"].astype(float), played["defended"].astype(float)
    timed = over_times.load()
    speed = over_times.check(timed)
    dew = spin_dew_effect(o, within_ground=True)
    results = Results.model_validate_json(
        json.dumps(
            {
                "schema_version": 1,
                "is_sample": False,
                "first_date": matches["date"].min(),
                "last_date": matches["date"].max(),
                "matches": len(matches),
                "overs": len(o),
                "first_test_season": FIRST_TEST_SEASON,
                "scores": scores,
                "chase_calibration": bins(kept["season"]["logistic"], chases["defended"], 10),
                "simulator": {
                    "matches": len(played),
                    "error": round(float(((p - y) ** 2).mean()), 4),
                    "baseline_error": round(float(y.var(ddof=0)), 4),
                    "calibration": bins(p, y, 5),
                },
                "dew": {
                    "runs": {
                        "low": round(dew["low"], 2),
                        "mid": round(dew["runs"], 2),
                        "high": round(dew["high"], 2),
                    },
                    "overs": dew["overs"],
                    "matches": dew["matches"],
                },
                "over_times": {
                    "innings": int(timed["innings_id"].nunique()) if len(timed) else 0,
                    "innings_needed": over_times.INNINGS_NEEDED,
                    "model": speed.model if speed else None,
                    "error_seconds": round(speed.error_seconds, 1) if speed else None,
                    "baseline_error_seconds": round(speed.baseline_error_seconds, 1)
                    if speed
                    else None,
                },
            }
        )
    )
    write("results.json", results.model_dump())

    write_scenarios(o, chases, settings)
    record(results, {**TREES, "run_shift": settings[0], "bowler_doubt": settings[1]})
    publish(matches, o, timed, speed)
    print("Now run `npm run data:sample` in web/ to list the new scenarios in the manifest.")


if __name__ == "__main__":
    main()
