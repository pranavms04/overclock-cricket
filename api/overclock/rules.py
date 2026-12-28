"""Loads config/rules.json, the single source of league rules."""

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import model_validator

from overclock.schemas import Strict, Text, WholeNonNegative, WholePositive

CutoffTest = Literal["start_of_20th", "end_of_20th"]

DEFAULT_PATH = Path(__file__).resolve().parents[2] / "config" / "rules.json"


class InningsRules(Strict):
    scheduled_overs: WholePositive
    play_seconds: WholeNonNegative
    timeout_seconds: WholeNonNegative
    seconds_per_over_lost: WholePositive


class CutoffRules(Strict):
    test: CutoffTest
    options: list[CutoffTest]

    @model_validator(mode="after")
    def test_is_an_option(self) -> Self:
        if self.test not in self.options:
            raise ValueError("cutoff.test must be one of cutoff.options")
        return self


class FieldingRules(Strict):
    powerplay_overs: WholePositive
    max_outside_powerplay: WholePositive
    max_outside_normal: WholePositive
    max_outside_penalty: WholePositive


class BowlingRules(Strict):
    max_overs_per_bowler: WholePositive
    allow_consecutive_overs: bool


class Rules(Strict):
    schema_version: Literal[1]
    notice: Text
    innings: InningsRules
    cutoff: CutoffRules
    fielding: FieldingRules
    bowling: BowlingRules


@lru_cache
def load_rules() -> Rules:
    path = Path(os.environ.get("OVERCLOCK_RULES_PATH", DEFAULT_PATH))
    return Rules.model_validate_json(path.read_text())
