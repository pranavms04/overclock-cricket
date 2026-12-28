"""Hourly weather from Open-Meteo, and a dew estimate made from it.

Nobody measures dew at IPL grounds, so `dew` is a stand-in: how close the air is to the
temperature at which water condenses. It is an estimate for an area several kilometres wide.
"""

import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import certifi
import pandas as pd

from overclock_ml.paths import REFERENCE, WEATHER

URL = "https://archive-api.open-meteo.com/v1/archive"
FIELDS = {
    "temperature_2m": "temperature_c",
    "relative_humidity_2m": "humidity_percent",
    "dew_point_2m": "dew_point_c",
}
WET_GAP, DRY_GAP = 2.0, 10.0
TLS = ssl.create_default_context(cafile=certifi.where())


def dew_estimate(temperature_c: pd.Series, dew_point_c: pd.Series) -> pd.Series:
    """1 when the air is within 2 degrees of condensing, 0 when it is 10 or more away."""
    gap = temperature_c - dew_point_c
    return ((DRY_GAP - gap) / (DRY_GAP - WET_GAP)).clip(0, 1)


def locate(venues: pd.Series) -> pd.DataFrame:
    places = pd.read_csv(REFERENCE / "venues.csv", comment="#")
    rows = []
    for venue in venues:
        found = places[[key in venue for key in places["match"]]]
        if len(found) != 1:
            raise ValueError(f"{venue!r} matches {len(found)} rows of venues.csv")
        rows.append(found.iloc[0][["lat", "lon"]])
    return pd.DataFrame(rows).set_index(venues.index).astype(float)


def _fetch(lat: float, lon: float, first: str, last: str) -> dict[str, list[object]]:
    cache = WEATHER / f"{lat}_{lon}_{first}_{last}.json"
    if not cache.exists():
        query = {
            "latitude": lat,
            "longitude": lon,
            "start_date": first,
            "end_date": last,
            "hourly": ",".join(FIELDS),
            "timezone": "UTC",
        }
        url = f"{URL}?{urllib.parse.urlencode(query)}"
        for attempt in range(5):
            try:
                with urllib.request.urlopen(url, timeout=60, context=TLS) as response:
                    body = response.read()
                break
            except urllib.error.HTTPError as error:
                if error.code != 429 or attempt == 4:
                    raise
                time.sleep(20 * (attempt + 1))
        WEATHER.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(body)
        time.sleep(0.25)
    hourly: dict[str, list[object]] = json.loads(cache.read_text())["hourly"]
    return hourly


def match_weather(matches: pd.DataFrame, hours: int = 5) -> pd.DataFrame:
    """One row per match and hour, from the hour of the start onwards."""
    m = matches.join(locate(matches["venue"]))
    groups = [(place, group) for place, group in m.groupby(["lat", "lon", "season"])]

    def fetch(item: tuple[tuple[float, float, int], pd.DataFrame]) -> dict[str, list[object]]:
        (lat, lon, _), group = item
        days = pd.to_datetime(group["date"])
        last = (days.max() + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
        return _fetch(lat, lon, days.min().strftime("%Y-%m-%d"), last)

    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(fetch, groups))

    frames = []
    for (_, group), hourly in zip(groups, answers, strict=True):
        table = pd.DataFrame(hourly).rename(columns=FIELDS)
        table["hour"] = pd.to_datetime(table.pop("time"), utc=True)
        for row in group.itertuples():
            start = row.start_utc.floor("h")
            end = start + pd.Timedelta(hours=hours)
            window = table[(table["hour"] >= start) & (table["hour"] < end)]
            frames.append(window.assign(match_id=row.match_id))
    out = pd.concat(frames, ignore_index=True)
    out["dew"] = dew_estimate(out["temperature_c"], out["dew_point_c"])
    return out


def innings_dew(matches: pd.DataFrame, weather: pd.DataFrame) -> pd.DataFrame:
    """Average dew estimate over the two hours each innings roughly spans."""
    w = weather.merge(matches[["match_id", "start_utc"]], on="match_id")
    since = (w["hour"] - w["start_utc"].dt.floor("h")).dt.total_seconds() / 3600
    parts = [
        w[(since >= a) & (since < a + 2)].groupby("match_id")["dew"].mean().rename(n)
        for n, a in ((1, 0), (2, 2))
    ]
    wide = pd.concat(parts, axis=1)
    return wide.stack().rename("dew").rename_axis(["match_id", "innings"]).reset_index()
