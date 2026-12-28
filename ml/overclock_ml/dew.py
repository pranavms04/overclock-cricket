"""Does the dew estimate make spin costlier than pace? The question the whole story rests on."""

from typing import Any

import numpy as np
import pandas as pd


def _strip(columns: pd.DataFrame, groups: list[pd.Series], rounds: int = 60) -> pd.DataFrame:
    """Removes the average of every group, over and over, until none is left."""
    for _ in range(rounds):
        for g in groups:
            columns = columns - columns.groupby(g.to_numpy()).transform("mean")
    return columns


def spin_dew_effect(o: pd.DataFrame, within_ground: bool) -> dict[str, Any]:
    """Extra runs an over of spin costs, compared with pace, in full dew rather than dry air.

    Compares overs of the same innings, allowing for the over number and wickets lost. With
    `within_ground`, spin's usual advantage at each ground in each era is also removed, so a
    ground that is both humid and good for spin cannot create the effect.
    """
    d = o[(o["legal_balls"] == 6) & o["type"].notna() & ~o["afternoon"]].copy()
    spin = d["is_spin"].astype(float)
    x = pd.DataFrame(
        {"y": d["runs"].astype(float), "effect": spin * d["dew"], "spin": spin}, index=d.index
    )
    x["wickets"] = d["wickets_before"].astype(float)
    groups = [d["match_id"] + "-" + d["innings"].astype(str), d["over"].astype(str)]
    if within_ground:
        era = (d["season"] // 5).astype(str)
        groups.append(d["venue"] + era + d["type"])
        x = x.drop(columns="spin")
    x = _strip(x, groups)
    names = [c for c in x.columns if c != "y"]
    a, y = x[names].to_numpy(), x["y"].to_numpy()
    b = np.linalg.lstsq(a, y, rcond=None)[0]
    bread = np.linalg.inv(a.T @ a)
    per_match = pd.DataFrame(a * (y - a @ b)[:, None]).groupby(d["match_id"].to_numpy()).sum()
    meat = per_match.to_numpy().T @ per_match.to_numpy()
    se = float(np.sqrt((bread @ meat @ bread)[0, 0]))
    return {
        "runs": float(b[0]),
        "low": float(b[0] - 1.96 * se),
        "high": float(b[0] + 1.96 * se),
        "overs": len(d),
        "matches": int(d["match_id"].nunique()),
    }
