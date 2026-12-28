"""A real chase, frozen after a number of overs, as the site's simulator needs it."""

import json
import re
from dataclasses import dataclass

import lightgbm as lgb
import numpy as np
import pandas as pd
from overclock.schemas import Scenario

from overclock_ml.evaluate import run_model
from overclock_ml.features import RUN_FEATURES
from overclock_ml.paths import SITE_DATA

DEATH_FROM = 17


@dataclass(frozen=True)
class OverModels:
    runs: lgb.LGBMRegressor
    wickets: lgb.LGBMRegressor
    runs_sd: float
    bowler_sd: float  # how far a bowler's true average may still sit from the model's


def fit(train: pd.DataFrame) -> OverModels:
    runs = run_model("full_runs").fit(train[RUN_FEATURES], train["full_runs"])
    wickets = run_model("wickets").fit(train[RUN_FEATURES], train["wickets"])
    late = train[train["over"] > 10]
    miss = late["full_runs"] - np.asarray(runs.predict(late[RUN_FEATURES]))
    per = miss.groupby(late["bowler_id"]).agg(["mean", "size"])
    per = per[per["size"] >= 20]
    noise = miss.var() / per["size"]
    spread = max(0.0, float(per["mean"].var() - noise.mean()))
    return OverModels(runs, wickets, float(miss.std()), max(0.3, float(np.sqrt(spread))))


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def freeze(
    o: pd.DataFrame, match_id: str, after: int, models: OverModels, when: str | None = None
) -> Scenario | None:
    """None when the chase was over by then, or a bowler's type is unknown. `when` replaces the
    date in the title."""
    innings = o[(o["match_id"] == match_id) & (o["innings"] == 2)].sort_values("over")
    first = o[(o["match_id"] == match_id) & (o["innings"] == 1)]
    past = innings[innings["over"] <= after]
    now = innings[innings["over"] == after + 1]
    if len(past) != after or now.empty or first.empty:
        return None
    state = now.iloc[0]
    used = innings.drop_duplicates("bowler_id")
    if used["type"].isna().any() or not 5 <= len(used) <= 7:
        return None
    sample = json.loads((SITE_DATA / "scenarios/sample-chase.json").read_text())
    speed = {
        kind: {
            key: round(np.mean([b["seconds"][key] for b in sample["bowlers"] if b["type"] == kind]))
            for key in ("mean", "sd")
        }
        for kind in ("pace", "spin")
    }

    usual = first.set_index("over")["usual_runs"].reindex(range(1, 21)).ffill()
    ahead = list(range(after + 1, 21))

    def rows(bowler: pd.Series, more_wickets: int = 0) -> pd.DataFrame:
        table = pd.DataFrame({"over": ahead})
        for c in ("innings", "rate_before", "required_rate", "venue_runs", "dew"):
            table[c] = float(state[c])
        table["wickets_before"] = min(9, int(state["wickets_before"]) + more_wickets)
        table["usual_runs"] = usual.loc[ahead].to_numpy()
        for c in ("is_spin", "is_pace", "bowler_runs", "bowler_wickets"):
            table[c] = float(bowler[c])
        return table[RUN_FEATURES]

    bowlers, drops = [], []
    late = np.array(ahead) >= DEATH_FROM
    for _, b in used.iterrows():
        runs = np.asarray(models.runs.predict(rows(b)))
        drops.append((runs - np.asarray(models.runs.predict(rows(b, 2)))).mean() / 2)
        middle = float(runs[~late].mean()) if (~late).any() else float(runs.mean())
        wickets = float(np.asarray(models.wickets.predict(rows(b))).mean())
        bowlers.append(
            {
                "id": slug(b["bowler"]),
                "name": b["bowler"],
                "type": b["type"],
                "overs_bowled": min(4, int((past["bowler_id"] == b["bowler_id"]).sum())),
                "seconds": {k: float(v) for k, v in speed[b["type"]].items()},
                "runs": {"mean": round(middle, 2), "sd": round(models.runs_sd, 2)},
                "wickets": round(wickets, 3),
                "dew_runs": 0.0,
                "death_runs": round(float(runs[late].mean()) - middle, 2),
            }
        )
    date = str(state["start_utc"].date())
    bowling = str(first["batting"].iloc[0])
    target = int(state["target"])
    batting = str(state["batting"])
    return Scenario.model_validate_json(
        json.dumps(
            {
                "schema_version": 1,
                "is_sample": True,
                "invented": ["over_times", "penalty_cost"],
                "id": f"{slug(bowling)}-{date}",
                "title": f"{bowling} defend {target - 1} v {batting}, {when or date}",
                "batting_team": batting,
                "bowling_team": bowling,
                "real_score": {
                    "runs": int(innings["runs"].sum()),
                    "wickets": int(innings["wickets"].sum()),
                },
                "state": {
                    "scheduled_overs": 20,
                    "overs_completed": after,
                    "runs": int(state["runs_before"]),
                    "wickets": int(state["wickets_before"]),
                    "target": target,
                    "elapsed_seconds": sample["state"]["elapsed_seconds"],
                    "timeout_seconds_taken": sample["state"]["timeout_seconds_taken"],
                    "allowance_seconds": 0,
                    "last_bowler_id": slug(past.iloc[-1]["bowler"]),
                    "dew": round(float(state["dew"]), 2),
                },
                "model": {
                    **sample["model"],
                    "runs_lost_per_wicket": round(max(0.0, float(np.mean(drops))), 2),
                    "death_from_over": DEATH_FROM,
                    "dew_rise_per_over": 0,
                    "uncertainty": {
                        "seconds": sample["model"]["uncertainty"]["seconds"],
                        "runs": round(models.bowler_sd, 2),
                    },
                },
                "bowlers": bowlers,
            }
        )
    )
