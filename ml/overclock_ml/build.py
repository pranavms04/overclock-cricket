"""Step 1: raw files to tidy tables in data/processed."""

from overclock_ml import tables, weather
from overclock_ml.paths import TABLES


def main() -> None:
    matches, overs, balls = tables.load()
    hourly = weather.match_weather(matches)
    overs = overs.merge(
        weather.innings_dew(matches, hourly), how="left", on=["match_id", "innings"]
    )
    TABLES.mkdir(parents=True, exist_ok=True)
    for name, table in {
        "matches": matches,
        "overs": overs,
        "balls": balls,
        "weather": hourly,
    }.items():
        table.to_parquet(TABLES / f"{name}.parquet", index=False)
        print(f"{name}: {len(table):,} rows")


if __name__ == "__main__":
    main()
