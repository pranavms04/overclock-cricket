import copy
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from overclock.cricsheet import parse_match, store
from overclock.db import engine
from overclock.settings import ENV_FILE


def innings(**changes: Any) -> dict[str, Any]:
    over = {"bowler": "A Bowler", "bowler_type": "spin", "wickets": 0, "delays": []}
    return {
        "match": {"title": "Reds v Blues", "venue": "Test Ground", "played_on": "2026-04-02"},
        "number": 1,
        "batting_team": "Reds",
        "bowling_team": "Blues",
        "scheduled_overs": 20,
        "allowance_seconds": 0,
        "replay_start_seconds": 512,
        "complete": True,
        "overs": [
            {**over, "over": 1, "start_seconds": 0, "end_seconds": 210},
            {
                **over,
                "over": 2,
                "start_seconds": 240,
                "end_seconds": 520,
                "wickets": 1,
                "delays": [
                    {"type": "wicket", "start_seconds": 300, "seconds": 70},
                    {"type": "timeout", "start_seconds": 520, "seconds": 150},
                ],
            },
        ],
    } | changes


CRICSHEET = {
    "info": {
        "teams": ["Reds", "Blues"],
        "venue": "Real Ground",
        "season": "2026",
        "dates": ["2026-04-02"],
    },
    "innings": [
        {
            "team": "Blues",
            "overs": [
                {
                    "over": 0,
                    "deliveries": [
                        {"bowler": "X One", "runs": {"total": 4}, "review": {}},
                        {"bowler": "Y Two", "runs": {"total": 1}, "wickets": [{"kind": "bowled"}]},
                        {
                            "bowler": "Y Two",
                            "runs": {"total": 0},
                            "wickets": [{"kind": "retired hurt"}],
                        },
                    ],
                }
            ],
        },
        {"team": "Reds", "target": {"overs": 9.2, "runs": 60}, "overs": []},
        {"team": "Reds", "super_over": True, "overs": []},
    ],
}


def load_cricsheet() -> None:
    bind = engine()
    assert bind is not None
    with Session(bind) as db, db.begin():
        store(db, [parse_match("77", copy.deepcopy(CRICSHEET))])


def test_migration_matches_the_tables(migrated: None) -> None:
    command.check(Config(ENV_FILE.parent / "alembic.ini"))


def test_migration_can_be_undone(migrated: None) -> None:
    config = Config(ENV_FILE.parent / "alembic.ini")
    command.downgrade(config, "base")
    command.upgrade(config, "head")


def test_save_edit_and_publish(tagger: TestClient) -> None:
    draft = innings(complete=False)
    created = tagger.post("/tagger/innings", json=draft)
    assert created.status_code == 201
    saved = created.json()
    assert saved == draft | {"id": saved["id"]}
    assert tagger.get("/matches").json() == []  # drafts stay private

    final = innings()
    final["overs"][0]["end_seconds"] = 205
    path = f"/tagger/innings/{saved['id']}"
    assert tagger.put(path, json=final).json() == final | {"id": saved["id"]}
    assert tagger.get("/tagger/innings").json() == [final | {"id": saved["id"]}]

    (summary,) = tagger.get("/matches").json()
    assert summary["innings"] == [1] and summary["is_sample"] is False
    detail = tagger.get(f"/matches/{summary['id']}").json()
    assert detail["innings"][0]["overs"] == final["overs"]


def test_the_same_innings_cannot_be_saved_twice(tagger: TestClient) -> None:
    assert tagger.post("/tagger/innings", json=innings()).status_code == 201
    assert tagger.post("/tagger/innings", json=innings()).status_code == 409
    assert tagger.post("/tagger/innings", json=innings(number=2)).status_code == 201
    assert tagger.get("/matches").json()[0]["innings"] == [1, 2]


def test_correcting_the_title_renames_the_match(tagger: TestClient) -> None:
    saved = tagger.post("/tagger/innings", json=innings()).json()
    match = {"title": "Reds v Greens", "venue": "Test Ground", "played_on": "2026-04-02"}
    path = f"/tagger/innings/{saved['id']}"
    assert tagger.put(path, json=innings(match=match)).status_code == 200
    assert [m["title"] for m in tagger.get("/matches").json()] == ["Reds v Greens"]


def test_missing_things(tagger: TestClient) -> None:
    assert tagger.put("/tagger/innings/999", json=innings()).status_code == 404
    assert tagger.get("/matches/999").status_code == 404
    assert tagger.get("/tagger/matches/999").status_code == 404


def test_real_matches_can_be_found_and_tagged(tagger: TestClient) -> None:
    load_cricsheet()
    for query in ("", "reds", "real 2026", "2026-04-02"):
        assert len(tagger.get("/tagger/matches", params={"q": query}).json()) == 1, query
    for query in ("greens", "%", "reds greens"):
        assert tagger.get("/tagger/matches", params={"q": query}).json() == [], query

    (choice,) = tagger.get("/tagger/matches").json()
    card = tagger.get(f"/tagger/matches/{choice['id']}").json()
    assert [i["batting_team"] for i in card["innings"]] == ["Blues", "Reds"]
    assert card["innings"][1]["target_overs"] is None
    expected = {"over": 1, "bowler": "X One", "balls": 3, "runs": 5, "wickets": 1, "reviews": 1}
    assert card["innings"][0]["overs"] == [expected]

    # Tagging attaches to the real match, keeps its venue, and teaches it the bowler's type.
    timed = innings()
    timed["overs"][0]["bowler"] = "X One"
    saved = tagger.post("/tagger/innings", json=timed).json()
    assert saved["match"]["venue"] == "Real Ground"
    assert tagger.get(f"/tagger/matches/{choice['id']}").json()["bowler_types"] == {"X One": "spin"}

    load_cricsheet()  # a newer file must not disturb saved times
    assert tagger.get("/tagger/innings").json() == [saved]

    # Moving the innings elsewhere leaves the real match in place.
    moved = innings(match={"title": "Other", "venue": "V", "played_on": "2026-05-01"})
    assert tagger.put(f"/tagger/innings/{saved['id']}", json=moved).status_code == 200
    assert len(tagger.get("/tagger/matches").json()) == 1


def test_a_match_typed_before_the_import_is_adopted(tagger: TestClient) -> None:
    saved = tagger.post("/tagger/innings", json=innings()).json()
    load_cricsheet()
    assert len(tagger.get("/tagger/matches").json()) == 1
    assert tagger.get("/tagger/innings").json()[0]["id"] == saved["id"]


def broken(change: str) -> dict[str, Any]:
    data = innings()
    first, second = data["overs"]
    match change:
        case "backwards":
            second["end_seconds"] = 200
        case "overlap":
            second["start_seconds"] = 205
        case "gap in numbers":
            second["over"] = 3
        case "late start":
            first["start_seconds"] = 5
        case "delays overlap":
            second["delays"][1]["start_seconds"] = 350
        case "delay into next over":
            first["delays"] = [{"type": "injury", "start_seconds": 200, "seconds": 100}]
        case "too many overs":
            data["scheduled_overs"] = 1
        case "blank title":
            data["match"]["title"] = "  "
        case "bad date":
            data["match"]["played_on"] = "2026-02-30"
        case "no overs":
            data["overs"] = []
        case "extra field":
            data["video_url"] = "x"
    return data


@pytest.mark.parametrize(
    "change",
    [
        "backwards",
        "overlap",
        "gap in numbers",
        "late start",
        "delays overlap",
        "delay into next over",
        "too many overs",
        "blank title",
        "bad date",
        "no overs",
        "extra field",
    ],
)
def test_impossible_innings_are_refused(tagger: TestClient, change: str) -> None:
    assert tagger.post("/tagger/innings", json=broken(change)).status_code == 422
