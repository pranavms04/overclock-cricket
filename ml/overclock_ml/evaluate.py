"""Step 2: test every model on matches it has not seen, next to a simple average."""

from collections.abc import Callable
from typing import Any, TypeAlias

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from overclock_ml.features import RUN_FEATURES

FIRST_TEST_SEASON = 2018
SEED = 20
# Fixed before looking at any test score, and deliberately cautious.
TREES: dict[str, Any] = {
    "n_estimators": 250,
    "learning_rate": 0.03,
    "num_leaves": 12,
    "min_child_samples": 200,
    "subsample": 0.8,
    "subsample_freq": 1,
    "colsample_bytree": 0.8,
    "reg_lambda": 10,
    "random_state": SEED,
    "n_jobs": 4,
    "verbose": -1,
}
USUAL = {"full_runs": "usual_runs", "wickets": "usual_wickets"}
CHASE_FEATURES = ["overs_left", "rate_gap", "need_scaled", "wickets_left"]

Frame: TypeAlias = pd.DataFrame  # noqa: UP040, mypy cannot follow `type` here
Predict = Callable[[Frame, Frame], np.ndarray]
Split = tuple[np.ndarray, np.ndarray]


def by_season(o: Frame) -> list[Split]:
    """Train on earlier seasons, test on the next: how the model would really be used."""
    seasons = [s for s in sorted(o["season"].unique()) if s >= FIRST_TEST_SEASON]
    s = o["season"].to_numpy()
    return [(np.flatnonzero(s < y), np.flatnonzero(s == y)) for y in seasons]


def by_match(o: Frame) -> list[Split]:
    return list(GroupKFold(5, shuffle=True, random_state=SEED).split(o, groups=o["match_id"]))


def out_of_sample(o: Frame, splits: list[Split], predict: Predict) -> pd.Series:
    out = pd.Series(np.nan, index=o.index)
    for train, test in splits:
        out.iloc[test] = predict(o.iloc[train], o.iloc[test])
    return out


def linear_columns(o: Frame) -> Frame:
    x = o[["usual_runs", "venue_runs", "bowler_runs", "bowler_wickets", "dew", "is_spin"]].copy()
    x["is_pace"] = o["is_pace"]
    x["wickets"] = o["wickets_before"]
    x["pressure"] = (o["required_rate"] - o["usual_runs"]).fillna(0).clip(-10, 15)
    x["chasing"] = (o["innings"] == 2).astype(int)
    x["spin_dew"] = o["is_spin"] * o["dew"]
    x["spin_death"] = o["is_spin"] * (o["over"] >= 17)
    x["wickets_late"] = o["wickets_before"] * (o["over"] >= 11)
    return x


def run_model(target: str) -> lgb.LGBMRegressor:
    return lgb.LGBMRegressor(objective="poisson" if target == "wickets" else "regression", **TREES)


def over_candidates(target: str) -> dict[str, Predict]:
    def linear(train: Frame, test: Frame) -> np.ndarray:
        model = make_pipeline(StandardScaler(), Ridge(alpha=100))
        model.fit(linear_columns(train), train[target])
        return np.asarray(model.predict(linear_columns(test))).clip(0.01)

    def trees(train: Frame, test: Frame) -> np.ndarray:
        model = run_model(target).fit(train[RUN_FEATURES], train[target])
        return np.asarray(model.predict(test[RUN_FEATURES]))

    return {
        "simple_average": lambda train, test: np.full(len(test), train[target].mean()),
        "recent_average": lambda _, test: test[USUAL[target]].to_numpy(),
        "linear": linear,
        "lightgbm": trees,
    }


def chase_columns(c: Frame) -> Frame:
    left = c["overs_left"]
    x = pd.DataFrame(index=c.index)
    x["rate_gap"] = c["need"] / left - c["league_rate"]
    x["need_scaled"] = (c["need"] - c["league_rate"] * left) / np.sqrt(left)
    x["overs_left"] = left
    x["wickets_left"] = c["wickets_left"]
    x["wickets_short"] = (c["wickets_left"] - 1) / np.sqrt(left)
    x["few_wickets"] = (c["wickets_left"] <= 3).astype(int)
    return x


def first_innings_columns(c: Frame) -> Frame:
    done = (21 - c["overs_left"] - 1) / 20
    x = pd.DataFrame(index=c.index)
    x["ahead"] = c["ahead"]
    x["ahead_late"] = c["ahead"] * done
    x["wickets_lost"] = 10 - c["wickets_left"]
    x["wickets_early"] = x["wickets_lost"] * (1 - done)
    x["done"] = done
    return x


def logistic_for(columns: Callable[[Frame], Frame]) -> Predict:
    def logistic(train: Frame, test: Frame) -> np.ndarray:
        model = make_pipeline(StandardScaler(), LogisticRegression(C=0.1))
        model.fit(columns(train), train["defended"])
        return np.asarray(model.predict_proba(columns(test))[:, 1])

    return logistic


def first_innings_candidates() -> dict[str, Predict]:
    return {
        "simple_average": lambda train, test: np.full(len(test), train["defended"].mean()),
        "logistic": logistic_for(first_innings_columns),
    }


def chase_candidates() -> dict[str, Predict]:

    def trees(train: Frame, test: Frame) -> np.ndarray:
        # Many overs of one match share one result, so leaves are kept large.
        params = TREES | {"num_leaves": 6, "min_child_samples": 400, "n_estimators": 150}
        model = lgb.LGBMClassifier(**params).fit(
            chase_columns(train)[CHASE_FEATURES], train["defended"]
        )
        return np.asarray(model.predict_proba(chase_columns(test)[CHASE_FEATURES]))[:, 1]

    return {
        "simple_average": lambda train, test: np.full(len(test), train["defended"].mean()),
        "logistic": logistic_for(chase_columns),
        "lightgbm": trees,
    }


def squared(y: np.ndarray, p: np.ndarray) -> np.ndarray:
    return (y - p) ** 2


def log_loss(y: np.ndarray, p: np.ndarray) -> np.ndarray:
    p = p.clip(1e-4, 1 - 1e-4)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def poisson_loss(y: np.ndarray, p: np.ndarray) -> np.ndarray:
    return 2 * (np.where(y > 0, y * np.log(np.maximum(y, 1) / p), 0) - (y - p))


def gain_range(loss: pd.Series, base: pd.Series, match: pd.Series) -> tuple[float, float]:
    """95% range for the percentage drop in loss, resampling whole matches."""
    per = pd.DataFrame({"a": loss, "b": base}).groupby(match.to_numpy()).sum().to_numpy()
    rng = np.random.default_rng(SEED)
    picks = rng.integers(0, len(per), (2000, len(per)))
    totals = per[picks].sum(axis=1)
    low, high = np.percentile(100 * (1 - totals[:, 0] / totals[:, 1]), [2.5, 97.5])
    return float(low), float(high)


def score(
    o: Frame,
    target: str,
    candidates: dict[str, Predict],
    losses: dict[str, Callable[[np.ndarray, np.ndarray], np.ndarray]],
    baseline: str,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, pd.Series]]]:
    rows, kept = [], {}
    y = o[target].to_numpy(dtype=float)
    for split_name, splits in {"season": by_season(o), "match": by_match(o)}.items():
        kept[split_name] = {n: out_of_sample(o, splits, f) for n, f in candidates.items()}
        seen = kept[split_name][baseline].notna()
        for name, p in kept[split_name].items():
            row: dict[str, Any] = {
                "split": split_name,
                "model": name,
                "overs": int(seen.sum()),
                "matches": int(o.loc[seen, "match_id"].nunique()),
            }
            for label, loss in losses.items():
                mine = pd.Series(loss(y, p.to_numpy()), index=o.index)[seen]
                base = pd.Series(loss(y, kept[split_name][baseline].to_numpy()), index=o.index)
                row[label] = float(mine.mean())
                if name != baseline:
                    row[f"{label}_gain"] = 100 * (1 - mine.mean() / base[seen].mean())
                    row[f"{label}_gain_range"] = gain_range(mine, base[seen], o["match_id"][seen])
            rows.append(row)
    return rows, kept


def calibration(p: pd.Series, y: pd.Series, bins: int = 10) -> list[dict[str, float]]:
    seen = p.notna()
    group = np.minimum((p[seen] * bins).astype(int), bins - 1)
    table = (
        pd.DataFrame({"p": p[seen], "y": y[seen]})
        .groupby(group)
        .agg(predicted=("p", "mean"), actual=("y", "mean"), states=("y", "size"))
    )
    return table.astype(float).to_dict("records")
