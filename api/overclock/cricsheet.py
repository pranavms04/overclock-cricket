"""Loads Cricsheet's IPL file (https://cricsheet.org, ODC Attribution License) into the database.

Safe to run again with a newer file: matches are updated in place and tagged times are kept.
"""

import json
import sys
import zipfile
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from overclock.db import MatchRow, ScorecardOverRow, ScorecardRow, engine

DEFAULT_FILE = Path(__file__).resolve().parents[2] / "data/raw/cricsheet/ipl_json.zip"
MAX_MATCH_BYTES = 5_000_000
NOT_A_WICKET = {"retired hurt", "retired not out"}


@dataclass(frozen=True)
class ParsedMatch:
    cricsheet_id: str
    title: str
    venue: str
    season: str
    played_on: date
    scorecards: list[dict[str, Any]]
    overs: list[dict[str, Any]]


def parse_match(cricsheet_id: str, data: dict[str, Any]) -> ParsedMatch:
    info = data["info"]
    teams: list[str] = info["teams"]
    scorecards, overs = [], []
    main_innings = [i for i in data["innings"] if not i.get("super_over")]
    for number, innings in enumerate(main_innings, start=1):
        batting = innings["team"]
        # A chase cut off mid-over has a target such as 9.2 overs; that is not a whole innings.
        target = innings.get("target", {}).get("overs")
        scorecards.append(
            {
                "number": number,
                "batting_team": batting,
                "bowling_team": next(t for t in teams if t != batting),
                "target_overs": target if isinstance(target, int) else None,
            }
        )
        for over in innings.get("overs", []):
            balls = over["deliveries"]
            overs.append(
                {
                    "innings_number": number,
                    "over_number": over["over"] + 1,
                    "bowler": balls[0]["bowler"],
                    "balls": len(balls),
                    "runs": sum(b["runs"]["total"] for b in balls),
                    "wickets": sum(
                        w["kind"] not in NOT_A_WICKET for b in balls for w in b.get("wickets", [])
                    ),
                    "reviews": sum("review" in b for b in balls),
                }
            )
    return ParsedMatch(
        cricsheet_id=cricsheet_id,
        title=" v ".join(teams),
        venue=info["venue"],
        season=str(info["season"]),
        played_on=date.fromisoformat(info["dates"][0]),
        scorecards=scorecards,
        overs=overs,
    )


def read_zip(path: Path) -> list[ParsedMatch]:
    parsed = []
    with zipfile.ZipFile(path) as archive:
        for entry in archive.infolist():
            if not entry.filename.endswith(".json"):
                continue
            if entry.file_size > MAX_MATCH_BYTES:
                raise ValueError(f"{entry.filename} is unexpectedly large")
            parsed.append(parse_match(Path(entry.filename).stem, json.loads(archive.read(entry))))
    return parsed


def store(db: Session, parsed: list[ParsedMatch]) -> None:
    rows = list(db.scalars(select(MatchRow)))
    by_id = {r.cricsheet_id: r for r in rows if r.cricsheet_id}
    # A match typed into the tagger before the import is adopted, not duplicated.
    typed = {(r.played_on, r.title): r for r in rows if not r.cricsheet_id}
    for m in parsed:
        row = by_id.get(m.cricsheet_id) or typed.get((m.played_on, m.title)) or MatchRow()
        row.cricsheet_id, row.title, row.venue = m.cricsheet_id, m.title, m.venue
        row.season, row.played_on, row.is_sample = m.season, m.played_on, False
        db.add(row)
        by_id[m.cricsheet_id] = row
    db.flush()

    ids = {m.cricsheet_id: by_id[m.cricsheet_id].id for m in parsed}
    db.execute(delete(ScorecardRow).where(ScorecardRow.match_id.in_(ids.values())))
    cards = [{"match_id": ids[m.cricsheet_id], **c} for m in parsed for c in m.scorecards]
    overs = [{"match_id": ids[m.cricsheet_id], **o} for m in parsed for o in m.overs]
    if cards:
        db.execute(insert(ScorecardRow), cards)
    if overs:
        db.execute(insert(ScorecardOverRow), overs)


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_FILE
    if not path.exists():
        sys.exit(f"{path} not found. Get it from https://cricsheet.org/downloads/ipl_json.zip")
    bind = engine()
    if bind is None:
        sys.exit("No database is set up. Run `uv run overclock-setup` first.")
    parsed = read_zip(path)
    with Session(bind) as db, db.begin():
        store(db, parsed)
    print(f"Loaded {len(parsed)} matches and {sum(len(m.overs) for m in parsed)} overs.")


if __name__ == "__main__":
    main()
