"""Seconds per over, learned only from innings timed in the tagger. Cricsheet has no times.

Until enough innings are timed, `check` says so and the site keeps its labelled sample speeds.
"""

from dataclasses import dataclass
from typing import Any

import lightgbm as lgb
import numpy as np
import pandas as pd
from overclock.db import InningsRow, engine
from sklearn.linear_model import RidgeCV
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

INNINGS_NEEDED = 20
CLEARLY = 0.98  # a fancier model must cut the error by at least 2%
FEATURES = ["is_spin", "is_pace", "powerplay", "death", "wickets", "reviews"]


def load() -> pd.DataFrame:
    """Finished innings only. Time-outs, injuries and other stoppages are not the bowler's doing."""
    rows: list[dict[str, Any]] = []
    db = engine()
    if db is None:
        return pd.DataFrame(rows)
    try:
        with Session(db) as session:
            for innings in session.scalars(select(InningsRow).where(InningsRow.complete)):
                overs = innings.overs
                for over, following in zip(overs, [*overs[1:], None], strict=True):
                    # The gap before the next over is part of what an over costs.
                    end = following.start_seconds if following else over.end_seconds
                    stopped = sum(d.seconds for d in over.delays if d.type not in _PLAY)
                    rows.append(
                        {
                            "match_id": innings.match_id,
                            "innings_id": innings.id,
                            "seconds": end - over.start_seconds - stopped,
                            "is_spin": int(over.bowler_type == "spin"),
                            "is_pace": int(over.bowler_type == "pace"),
                            "powerplay": int(over.number <= 6),
                            "death": int(over.number >= 17),
                            "wickets": over.wickets,
                            "reviews": sum(d.type == "review" for d in over.delays),
                        }
                    )
    except OperationalError:
        print("The database is off, so timed innings were not read.")
    return pd.DataFrame(rows)


_PLAY = {"wicket", "review"}


def _model(name: str) -> Any:
    if name == "ridge":
        return make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(-1, 3, 9)))
    return lgb.LGBMRegressor(
        n_estimators=80, learning_rate=0.05, num_leaves=4, min_child_samples=20, verbose=-1
    )


@dataclass(frozen=True)
class Speed:
    model: str
    error_seconds: float
    baseline_error_seconds: float
    fitted: Any
    sd: float  # typical distance between a prediction and the real over, to simulate with


def check(overs: pd.DataFrame) -> Speed | None:
    """Leaves out one whole match at a time. A fancier model must beat every simpler one."""
    if overs.empty or overs["innings_id"].nunique() < INNINGS_NEEDED:
        return None
    y = overs["seconds"].astype(float)
    guesses = {n: pd.Series(np.nan, index=y.index) for n in ("simple_average", "ridge", "lightgbm")}
    for match in overs["match_id"].unique():
        test = overs["match_id"] == match
        guesses["simple_average"][test] = y[~test].mean()
        for name in ("ridge", "lightgbm"):
            fitted = _model(name).fit(overs.loc[~test, FEATURES], y[~test])
            guesses[name][test] = fitted.predict(overs.loc[test, FEATURES])
    errors = {n: float((y - g).abs().mean()) for n, g in guesses.items()}
    best = "simple_average"
    for name in ("ridge", "lightgbm"):
        if errors[name] < CLEARLY * errors[best]:
            best = name
    fitted = None if best == "simple_average" else _model(best).fit(overs[FEATURES], y)
    sd = float((y - guesses[best]).std())
    return Speed(best, errors[best], errors["simple_average"], fitted, sd)
