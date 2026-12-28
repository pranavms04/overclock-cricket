"""What is known before an over starts. Nothing here may look at that match's later overs."""

import numpy as np
import pandas as pd

RECENT_MATCHES = 100
FORM_SHRINK = 30  # A bowler with 30 past overs gets half weight, half league average.

RUN_FEATURES = [
    "over",
    "innings",
    "wickets_before",
    "rate_before",
    "required_rate",
    "is_spin",
    "is_pace",
    "usual_runs",
    "venue_runs",
    "bowler_runs",
    "bowler_wickets",
    "dew",
]


def _past(values: pd.Series, by: pd.Series, match: pd.Series, shrink: float) -> pd.Series:
    """Shrunk average of earlier matches only, per value of `by`. Rows must be in date order."""
    frame = pd.DataFrame({"v": values, "by": by, "match": match})
    per = frame.groupby(["by", "match"], sort=False)["v"].agg(["sum", "size"])
    before = per.groupby(level="by", sort=False).cumsum() - per
    average = before["sum"] / (before["size"] + shrink)
    keys = pd.MultiIndex.from_frame(frame[["by", "match"]])
    return pd.Series(average.reindex(keys).to_numpy(), index=values.index)


def usual_by_over(overs: pd.DataFrame, column: str) -> pd.Series:
    """League average for this over number in the previous matches: the simple benchmark."""
    order = pd.Series(range(overs["match_id"].nunique()), index=overs["match_id"].unique())
    wide = overs.pivot_table(index="match_id", columns="over", values=column, aggfunc="mean")
    wide = wide.loc[order.index]
    recent = wide.shift(1).rolling(RECENT_MATCHES, min_periods=20).mean()
    keys = pd.MultiIndex.from_frame(overs[["match_id", "over"]])
    return pd.Series(recent.stack().reindex(keys).to_numpy(), index=overs.index)


def build(matches: pd.DataFrame, overs: pd.DataFrame) -> pd.DataFrame:
    info = matches[["match_id", "season", "venue", "afternoon", "rain_rule", "start_utc"]]
    o = overs.merge(info, on="match_id").sort_values(
        ["start_utc", "match_id", "innings", "over"], ignore_index=True
    )
    o["is_spin"] = (o["type"] == "spin").astype(int)
    o["is_pace"] = (o["type"] == "pace").astype(int)
    done = o["over"] - 1
    o["rate_before"] = np.where(done > 0, o["runs_before"] / done.clip(lower=1), np.nan)
    left = o["target_overs"].fillna(20) - done
    o["required_rate"] = (o["target"] - o["runs_before"]) / left.clip(lower=1)
    o["usual_runs"] = usual_by_over(o, "runs")
    o["usual_wickets"] = usual_by_over(o, "wickets")
    extra = (o["runs"] - o["usual_runs"]).fillna(0)
    o["venue_runs"] = _past(extra, o["venue"], o["match_id"], 200)
    o["bowler_runs"] = _past(extra, o["bowler_id"], o["match_id"], FORM_SHRINK)
    extra = (o["wickets"] - o["usual_wickets"]).fillna(0)
    o["bowler_wickets"] = _past(extra, o["bowler_id"], o["match_id"], FORM_SHRINK)
    o["usable"] = o["usual_runs"].notna() & ~o["rain_rule"]
    # Dropping overs cut short by the winning hit would hide the most expensive ones. Instead the
    # missing balls are filled in at the usual rate.
    all_out = o["wickets_before"] + o["wickets"] >= 10
    missing = (6 - o["legal_balls"]).clip(lower=0).where(~all_out, 0)
    o["full_runs"] = o["runs"] + missing * o["usual_runs"].fillna(0) / 6
    return o


def first_innings_states(matches: pd.DataFrame, o: pd.DataFrame) -> pd.DataFrame:
    """The start of every over of every full first innings, and whether the bowling side won."""
    ok = matches[~matches["rain_rule"] & ~matches["no_result"] & ~matches["tied"]]
    c = o[(o["innings"] == 1) & o["usual_runs"].notna()].merge(
        ok[["match_id", "winner"]], on="match_id"
    )
    c["overs_left"] = 21 - c["over"]
    usual = c.groupby("match_id")["usual_runs"]
    c["ahead"] = c["runs_before"] - (usual.cumsum() - c["usual_runs"])
    c["wickets_left"] = 10 - c["wickets_before"]
    c["defended"] = (c["winner"] != c["batting"]).astype(int)
    return c.reset_index(drop=True)


def chase_states(matches: pd.DataFrame, o: pd.DataFrame) -> pd.DataFrame:
    """The start of every over of every finished 20-over chase, and who won."""
    ok = matches[~matches["rain_rule"] & ~matches["no_result"] & ~matches["tied"]]
    c = o[(o["innings"] == 2) & (o["target_overs"] == 20)].merge(
        ok[["match_id", "winner"]], on="match_id"
    )
    c["overs_left"] = 21 - c["over"]
    # The league's recent scoring rate, because what counts as a hard chase keeps changing.
    rate = o[["match_id", "usual_runs"]].groupby("match_id")["usual_runs"].mean()
    c["league_rate"] = c["match_id"].map(rate)
    c = c[c["league_rate"].notna()].reset_index(drop=True)
    c["need"] = c["target"] - c["runs_before"]
    c["wickets_left"] = 10 - c["wickets_before"]
    c["defended"] = (c["winner"] != c["batting"]).astype(int)
    return c
