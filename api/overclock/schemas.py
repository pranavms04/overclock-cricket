"""Shared data types. Mirrors web/src/data/schemas.ts; both test suites read the same files."""

from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Id = Annotated[str, Field(pattern=r"^[a-z0-9-]+$")]
Text = Annotated[str, Field(min_length=1)]
WholeNonNegative = Annotated[int, Field(ge=0)]
WholePositive = Annotated[int, Field(gt=0)]
Positive = Annotated[float, Field(gt=0)]
Probability = Annotated[float, Field(ge=0, le=1)]
Wickets = Annotated[int, Field(ge=0, le=10)]
Overs = Annotated[int, Field(ge=1, le=20)]

BowlerType = Literal["pace", "spin"]
DelayType = Literal["wicket", "review", "timeout", "injury", "other"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)


class ProbabilityRange(Strict):
    low: Probability
    mid: Probability
    high: Probability

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if not self.low <= self.mid <= self.high:
            raise ValueError("range must be low <= mid <= high")
        return self


class Delay(Strict):
    type: DelayType
    seconds: WholePositive


class Ball(Strict):
    runs: WholeNonNegative
    wicket: bool


class Over(Strict):
    over: Overs
    bowler_id: Id
    # None when nobody has timed the innings. Never filled with a guess for a real match.
    start_seconds: WholeNonNegative | None
    end_seconds: WholeNonNegative | None
    runs: WholeNonNegative
    wickets: Wickets
    delays: list[Delay]
    balls: list[Ball] | None = None  # as bowled, wides and no-balls included
    penalty_risk: ProbabilityRange | None
    win_probability: ProbabilityRange  # of the bowling side, once the over is done

    @model_validator(mode="after")
    def takes_time(self) -> Self:
        if (self.start_seconds is None) != (self.end_seconds is None):
            raise ValueError("an over needs both times or neither")
        if (
            self.start_seconds is not None
            and self.end_seconds is not None
            and self.end_seconds <= self.start_seconds
        ):
            raise ValueError("over must end after it starts")
        return self


class Bowler(Strict):
    id: Id
    name: Text
    type: BowlerType | None  # None when we do not know


class Innings(Strict):
    number: Literal[1, 2]
    batting_team: Text
    bowling_team: Text
    scheduled_overs: Overs
    allowance_seconds: WholeNonNegative  # extra time granted by the umpires
    target: WholePositive | None
    bowlers: Annotated[list[Bowler], Field(min_length=1)]
    overs: Annotated[list[Over], Field(min_length=1)]

    @model_validator(mode="after")
    def consistent(self) -> Self:
        known = {b.id for b in self.bowlers}
        previous_end = 0
        for expected, over in enumerate(self.overs, start=1):
            if over.over != expected:
                raise ValueError(f"over {over.over} out of order")
            if over.bowler_id not in known:
                raise ValueError(f"unknown bowler {over.bowler_id}")
            if (over.start_seconds is None) != (self.overs[0].start_seconds is None):
                raise ValueError("time every over of an innings or none")
            if over.start_seconds is None or over.end_seconds is None:
                continue
            if over.start_seconds < previous_end:
                raise ValueError(f"over {over.over} overlaps the one before")
            previous_end = over.end_seconds
        if len(self.overs) > self.scheduled_overs:
            raise ValueError("more overs than scheduled")
        return self


class DataFile(Strict):
    schema_version: Literal[1]
    is_sample: bool  # required on purpose: no file may be silent about this


class Match(DataFile):
    id: Id
    title: Text
    venue: Text
    innings: Annotated[list[Innings], Field(min_length=1, max_length=2)]


class Normal(Strict):
    mean: Positive
    sd: Positive


class ScenarioBowler(Strict):
    id: Id
    name: Text
    type: BowlerType
    overs_bowled: Annotated[int, Field(ge=0, le=4)]
    seconds: Normal
    runs: Normal
    wickets: Positive  # average per over
    dew_runs: Annotated[float, Field(ge=0)]
    death_runs: float  # below 0 for bowlers who do better late on


class Uncertainty(Strict):
    seconds: Annotated[float, Field(ge=0)]
    runs: Annotated[float, Field(ge=0)]


class ScenarioModel(Strict):
    seconds_per_wicket: WholeNonNegative
    runs_lost_per_wicket: Annotated[float, Field(ge=0)]
    death_from_over: Overs
    dew_rise_per_over: Probability
    penalty_runs: Annotated[float, Field(ge=0)]
    timeout_after_over: Overs
    uncertainty: Uncertainty


class ScenarioState(Strict):
    scheduled_overs: Overs
    overs_completed: WholeNonNegative
    runs: WholeNonNegative
    wickets: Wickets
    target: WholePositive
    elapsed_seconds: WholeNonNegative
    timeout_seconds_taken: WholeNonNegative
    allowance_seconds: WholeNonNegative
    last_bowler_id: Id | None
    dew: Probability  # weather-based proxy, not a measurement


class RealScore(Strict):
    runs: WholeNonNegative
    wickets: Wickets


class Scenario(DataFile):
    invented: list[Literal["over_times", "penalty_cost"]] | None = None  # None: all of it
    id: Id
    title: Text
    batting_team: Text
    bowling_team: Text
    real_score: RealScore | None = None  # where the chase really ended; None for invented ones
    state: ScenarioState
    model: ScenarioModel
    bowlers: Annotated[list[ScenarioBowler], Field(min_length=2)]


class OverSeconds(Strict):
    pace: WholePositive
    spin: WholePositive


class LostSeconds(Strict):
    walk_back: WholeNonNegative
    field_change: WholeNonNegative
    review: WholeNonNegative


class Story(DataFile):
    over_seconds: OverSeconds
    lost_seconds: LostSeconds


class ManifestEntry(Strict):
    id: Id
    title: Text


class Manifest(DataFile):
    matches: list[ManifestEntry]
    scenarios: list[ManifestEntry]


class Gain(Strict):
    """Percentage by which a model's error is lower than the baseline's, with a 95% range."""

    low: float
    mid: float
    high: float


class ModelScore(Strict):
    question: Literal["runs", "wickets", "first_innings", "chase"]
    split: Literal["season", "match"]
    model: Literal["simple_average", "recent_average", "linear", "logistic", "lightgbm"]
    rows: WholePositive  # overs, or match states at the start of an over
    matches: WholePositive
    error: Positive
    gain: Gain | None  # None for the baseline itself


class CalibrationBin(Strict):
    predicted: Probability
    actual: Probability
    count: WholePositive


class SimulatorCheck(Strict):
    matches: WholePositive
    error: Positive
    baseline_error: Positive
    calibration: list[CalibrationBin]


class DewCheck(Strict):
    runs: Gain  # extra runs an over of spin costs in full dew, compared with pace
    overs: WholePositive
    matches: WholePositive


class OverTimeCheck(Strict):
    innings: WholeNonNegative
    innings_needed: WholePositive
    model: Literal["simple_average", "ridge", "lightgbm"] | None
    error_seconds: Positive | None
    baseline_error_seconds: Positive | None


class Results(DataFile):
    first_date: Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
    last_date: Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
    matches: WholePositive
    overs: WholePositive
    first_test_season: WholePositive
    scores: list[ModelScore]
    chase_calibration: list[CalibrationBin]
    simulator: SimulatorCheck
    dew: DewCheck
    over_times: OverTimeCheck


class MeanRange(Strict):
    mean: Positive
    low: float
    high: float
    overs: WholePositive


class ByOver(Strict):
    over: Overs
    pace: MeanRange | None  # None when too few overs were bowled to say anything
    spin: MeanRange | None
    spin_share: Probability


class ByDew(Strict):
    label: Text
    pace: MeanRange
    spin: MeanRange


class BySeason(Strict):
    season: WholePositive
    runs: MeanRange


class TimeGroup(MeanRange):
    label: Text


class TimeGroups(Strict):
    """Seconds per over without time-outs. Low and high hold the middle 80% of overs."""

    innings: WholePositive
    overs: WholePositive
    type: list[TimeGroup]
    phase: list[TimeGroup]
    wickets: list[TimeGroup]
    reviews: list[TimeGroup]


class SampleTimes(DataFile):
    times: TimeGroups


class Insights(DataFile):
    """Real matches only. Low and high are the 95% range of each average."""

    first_season: WholePositive
    last_season: WholePositive
    matches: WholePositive
    overs: WholePositive
    night_matches: WholePositive
    by_over: list[ByOver]
    by_dew: list[ByDew]
    by_season: list[BySeason]
    times: TimeGroups | None  # None until enough innings are timed


# Tagged timings: what the tagger sends and the API returns.

Name = Annotated[str, Field(min_length=1, max_length=120, pattern=r"\S")]
Seconds = Annotated[int, Field(ge=0, le=6 * 60 * 60)]


class TaggedDelay(Strict):
    type: DelayType
    start_seconds: Seconds
    seconds: Annotated[int, Field(gt=0, le=6 * 60 * 60)]


class TaggedOver(Strict):
    over: Overs
    bowler: Name | None
    bowler_type: BowlerType | None
    start_seconds: Seconds  # since the first ball of the innings
    end_seconds: Seconds
    wickets: Wickets
    delays: Annotated[list[TaggedDelay], Field(max_length=30)]


class TaggedMatch(Strict):
    title: Name
    venue: Name
    played_on: Annotated[date, Field(strict=False)]


class TaggedInnings(Strict):
    match: TaggedMatch
    number: Literal[1, 2]
    batting_team: Name
    bowling_team: Name
    scheduled_overs: Overs
    allowance_seconds: Seconds
    replay_start_seconds: Annotated[int, Field(ge=0, le=24 * 60 * 60)]
    complete: bool
    overs: Annotated[list[TaggedOver], Field(min_length=1, max_length=20)]

    @model_validator(mode="after")
    def consistent(self) -> Self:
        if len(self.overs) > self.scheduled_overs:
            raise ValueError("more overs than scheduled")
        if self.overs[0].start_seconds != 0:
            raise ValueError("times must count from the start of the first over")
        for i, over in enumerate(self.overs):
            if over.over != i + 1:
                raise ValueError(f"over {over.over} out of order")
            if over.end_seconds <= over.start_seconds:
                raise ValueError(f"over {over.over} must end after it starts")
            following = self.overs[i + 1] if i + 1 < len(self.overs) else None
            if following and following.start_seconds < over.end_seconds:
                raise ValueError(f"over {following.over} overlaps the one before")
            free_from = over.start_seconds
            for delay in over.delays:
                if delay.start_seconds < free_from:
                    raise ValueError(f"delays in over {over.over} overlap or start too early")
                free_from = delay.start_seconds + delay.seconds
            if following and free_from > following.start_seconds and over.delays:
                raise ValueError(f"a delay in over {over.over} runs into the next over")
        return self


class SavedInnings(TaggedInnings):
    id: int


class MatchSummary(TaggedMatch):
    id: int
    is_sample: bool
    innings: list[Literal[1, 2]]


class MatchTimings(TaggedMatch):
    id: int
    is_sample: bool
    innings: list[SavedInnings]


class MatchChoice(TaggedMatch):
    """A real match to pick in the tagger."""

    id: int
    season: str | None


class ScorecardOver(Strict):
    over: int
    bowler: str
    balls: int
    runs: int
    wickets: int
    reviews: int


class Scorecard(Strict):
    number: int
    batting_team: str
    bowling_team: str
    target_overs: int | None
    overs: list[ScorecardOver]


class MatchCard(MatchChoice):
    innings: list[Scorecard]
    bowler_types: dict[str, BowlerType]  # as tagged before; Cricsheet does not record them


class SimulateRequest(Strict):
    """Any match situation. The size limits keep one request to about a second of work."""

    scenario: Scenario

    @model_validator(mode="after")
    def playable(self) -> Self:
        state, bowlers = self.scenario.state, self.scenario.bowlers
        ids = [b.id for b in bowlers]
        if len(bowlers) > 7:
            raise ValueError("at most 7 bowlers")
        if len(set(ids)) != len(ids):
            raise ValueError("bowler ids must be different")
        if state.last_bowler_id is not None and state.last_bowler_id not in ids:
            raise ValueError("last_bowler_id is not one of the bowlers")
        if not 1 <= state.scheduled_overs - state.overs_completed <= 8:
            raise ValueError("between 1 and 8 overs must be left")
        if state.runs >= state.target or state.wickets == 10:
            raise ValueError("the innings is already over")
        return self
