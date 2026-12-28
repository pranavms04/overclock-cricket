"""The Python simulator must give the website's answers, not just similar ones."""

import copy
import json
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from overclock.rules import CutoffRules, load_rules
from overclock.schemas import Scenario
from overclock.simulate import forecast

CASES = json.loads((Path(__file__).parent / "fixtures" / "forecast.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_matches_the_website(case: dict[str, Any]) -> None:
    rules = load_rules()
    cutoff = CutoffRules(test=case["cutoff_test"], options=rules.cutoff.options)
    options = forecast(
        Scenario.model_validate(case["scenario"]), rules.model_copy(update={"cutoff": cutoff})
    )
    assert [(o.id, o.plan) for o in options] == [(o["id"], o["plan"]) for o in case["options"]]
    for ours, theirs in zip(options, case["options"], strict=True):
        pairs = {
            "seconds": ours.seconds,
            "runs": ours.runs,
            "penaltyRisk": ours.penalty_risk,
            "winProbability": ours.win_probability,
        }
        for name, value in pairs.items():
            assert value.model_dump() == pytest.approx(theirs[name], abs=1e-9), (ours.id, name)


def test_simulate_endpoint(client: TestClient) -> None:
    response = client.post("/simulate", json={"scenario": CASES[0]["scenario"]})
    assert response.status_code == 200
    body = response.json()
    assert body["is_sample"] is True and body["trials"] == 5000
    assert body["options"][0]["id"] == CASES[0]["options"][0]["id"]


def _seven_fresh_bowlers() -> dict[str, Any]:
    scenario = copy.deepcopy(CASES[0]["scenario"])
    scenario["bowlers"].append({**scenario["bowlers"][0], "id": "extra"})
    for bowler in scenario["bowlers"]:
        bowler["overs_bowled"] = 0
    return scenario  # type: ignore[no-any-return]


def test_the_largest_request_is_still_quick(client: TestClient) -> None:
    started = time.perf_counter()
    assert client.post("/simulate", json={"scenario": _seven_fresh_bowlers()}).status_code == 200
    assert time.perf_counter() - started < 5


@pytest.mark.parametrize(
    "state",
    [
        {"overs_completed": 2},
        {"overs_completed": 20},
        {"runs": 173},
        {"wickets": 10},
        {"last_bowler_id": "nobody"},
        {"dew": 1.5},
        {"target": "173"},
    ],
    ids=str,
)
def test_bad_situations_are_refused(client: TestClient, state: dict[str, Any]) -> None:
    scenario = copy.deepcopy(CASES[0]["scenario"])
    scenario["state"] |= state
    assert client.post("/simulate", json={"scenario": scenario}).status_code == 422


def test_infinity_is_refused(client: TestClient) -> None:
    text = json.dumps({"scenario": CASES[0]["scenario"]}).replace('"mean": 268', '"mean": Infinity')
    headers = {"Content-Type": "application/json"}
    assert "Infinity" in text
    assert client.post("/simulate", content=text, headers=headers).status_code == 422


def test_simulate_is_rate_limited(client: TestClient) -> None:
    codes = [client.post("/simulate", json={"scenario": {}}).status_code for _ in range(12)]
    assert codes == [422] * 10 + [429] * 2


def test_huge_bodies_are_refused(client: TestClient) -> None:
    assert client.post("/simulate", content=b"x" * 300_000).status_code == 413
    assert client.post("/simulate", content=iter([b"x" * 10])).status_code == 411
