"""The Python types must accept exactly the files the website reads."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from overclock.main import app
from overclock.rules import load_rules
from overclock.schemas import Insights, Manifest, Match, Results, SampleTimes, Scenario, Story

DATA = Path(__file__).resolve().parents[2] / "web" / "public" / "data"
MATCHES = sorted((DATA / "matches").glob("*.json"))
SCENARIOS = sorted((DATA / "scenarios").glob("*.json"))


def test_sample_files_exist() -> None:
    assert MATCHES and SCENARIOS


@pytest.mark.parametrize("path", MATCHES, ids=lambda p: p.stem)
def test_match_files(path: Path) -> None:
    match = Match.model_validate_json(path.read_text())
    assert match.is_sample or not match.id.startswith("sample")


@pytest.mark.parametrize("path", SCENARIOS, ids=lambda p: p.stem)
def test_scenario_files(path: Path) -> None:
    scenario = Scenario.model_validate_json(path.read_text())
    assert scenario.is_sample or not scenario.id.startswith("sample")


def test_story_file() -> None:
    story = Story.model_validate_json((DATA / "story.json").read_text())
    assert story.over_seconds.spin < story.over_seconds.pace


def test_results_file() -> None:
    results = Results.model_validate_json((DATA / "results.json").read_text())
    assert not results.is_sample


def test_chart_files() -> None:
    assert not Insights.model_validate_json((DATA / "insights.json").read_text()).is_sample
    assert SampleTimes.model_validate_json((DATA / "sample-times.json").read_text()).is_sample


def test_real_matches_have_no_invented_clock() -> None:
    for path in MATCHES:
        match = Match.model_validate_json(path.read_text())
        for over in (o for i in match.innings for o in i.overs):
            if not match.is_sample and over.start_seconds is None:
                assert over.penalty_risk is None


def test_manifest() -> None:
    manifest = Manifest.model_validate_json((DATA / "manifest.json").read_text())
    assert {m.id for m in manifest.matches} == {p.stem for p in MATCHES}


@pytest.mark.parametrize("change", ["drop_flag", "extra_field", "bad_range", "unknown_bowler"])
def test_bad_match_is_rejected(change: str) -> None:
    data = json.loads(MATCHES[0].read_text())
    over = data["innings"][0]["overs"][0]
    if change == "drop_flag":
        del data["is_sample"]
    elif change == "extra_field":
        data["accuracy"] = 0.9
    elif change == "bad_range":
        over["penalty_risk"] = {"low": 0.9, "mid": 0.5, "high": 0.6}
    else:
        over["bowler_id"] = "nobody"
    with pytest.raises(ValidationError):
        Match.model_validate_json(json.dumps(data))


def test_rules_match_the_brief() -> None:
    rules = load_rules()
    assert rules.innings.play_seconds + rules.innings.timeout_seconds == 90 * 60
    assert rules.innings.seconds_per_over_lost == 4 * 60 + 15
    assert rules.fielding.max_outside_normal - rules.fielding.max_outside_penalty == 1


def test_health() -> None:
    response = TestClient(app).get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "rules_schema_version": 1}
