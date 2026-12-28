"""The website's simulator (web/src/domain/forecast.ts), ported line for line.

Both draw the same random numbers, so they give the same answer. tests/test_simulate.py
compares them; change one and you must change the other.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import numpy as np
from numpy.typing import NDArray

from overclock.rules import Rules
from overclock.schemas import ProbabilityRange, Scenario, ScenarioBowler, Strict

Floats = NDArray[np.float64]

GROUPS = 20
PER_GROUP = 250
TRIALS = GROUPS * PER_GROUP
STRIDE = 20  # draws kept per trial, one per possible over
SHORTLIST = 60
Z80 = 1.2816
MIN_OVER_SECONDS = 120
MAX_OVER_RUNS = 36
ALL_OUT = 10


class Range(Strict):
    low: float
    mid: float
    high: float


class Option(Strict):
    id: str
    seconds: Range
    runs: Range
    penalty_risk: ProbabilityRange
    win_probability: ProbabilityRange
    plan: list[str]


def uniforms(seed: int, count: int) -> Floats:
    """mulberry32. Its state only ever steps by a constant, so all draws can be made at once."""
    mask = np.uint64(0xFFFFFFFF)

    def imul(a: NDArray[np.uint64], b: NDArray[np.uint64]) -> NDArray[np.uint64]:
        return (a * b) & mask

    steps = np.arange(1, count + 1, dtype=np.uint64)
    a = (np.uint64(seed) + steps * np.uint64(0x6D2B79F5)) & mask
    t = imul(a ^ (a >> np.uint64(15)), a | np.uint64(1))
    t = ((t + imul(t ^ (t >> np.uint64(7)), t | np.uint64(61))) & mask) ^ t
    return np.asarray((t ^ (t >> np.uint64(14))) / 4294967296, dtype=np.float64)


def _gaussian(u: Floats, v: Floats) -> Floats:
    return np.asarray(np.sqrt(-2 * np.log(1 - u)) * np.cos(2 * np.pi * v))


@lru_cache(maxsize=1)
def _draws() -> tuple[Floats, Floats, Floats, Floats, Floats]:
    overs, nudges = TRIALS * STRIDE, GROUPS * STRIDE
    raw = uniforms(20, overs * 5 + nudges * 4)
    luck = raw[: overs * 5].reshape(TRIALS, STRIDE, 5)
    nudge = raw[overs * 5 :].reshape(GROUPS, STRIDE, 4)
    return (
        _gaussian(luck[..., 0], luck[..., 1]),
        _gaussian(luck[..., 2], luck[..., 3]),
        luck[..., 4],
        _gaussian(nudge[..., 0], nudge[..., 1]),
        _gaussian(nudge[..., 2], nudge[..., 3]),
    )


def _normal_cdf(x: float) -> float:
    t = 1 / (1 + (0.3275911 * abs(x)) / math.sqrt(2))
    poly = 0.254829592 + t * (
        -0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))
    )
    tail = t * poly * math.exp((-x * x) / 2)
    return 1 - tail / 2 if x >= 0 else tail / 2


@dataclass(frozen=True)
class Situation:
    scenario: Scenario
    rules: Rules
    deadline: int
    overs_left: int

    @classmethod
    def of(cls, scenario: Scenario, rules: Rules) -> "Situation":
        state, innings = scenario.state, rules.innings
        lost = innings.scheduled_overs - state.scheduled_overs
        allowance = (
            innings.play_seconds
            + innings.timeout_seconds
            - lost * innings.seconds_per_over_lost
            + state.allowance_seconds
        )
        if rules.cutoff.test == "end_of_20th":
            allowance -= innings.seconds_per_over_lost
        return cls(scenario, rules, allowance, state.scheduled_overs - state.overs_completed)

    def dew_after(self, overs: float) -> float:
        rise = self.scenario.model.dew_rise_per_over
        return min(1.0, self.scenario.state.dew + rise * overs)

    def timeout_after(self, over: int) -> int:
        if over != self.scenario.model.timeout_after_over:
            return 0
        return max(
            0, self.rules.innings.timeout_seconds - self.scenario.state.timeout_seconds_taken
        )

    def adjustment(self, b: ScenarioBowler, over: int, dew: float) -> float:
        late = b.death_runs if over >= self.scenario.model.death_from_over else 0
        return dew * b.dew_runs + late


def eligible(scenario: Scenario, rules: Rules) -> list[bool]:
    """Mirrors web/src/domain/eligibility.ts, including the look-ahead."""
    limit, repeat = rules.bowling.max_overs_per_bowler, rules.bowling.allow_consecutive_overs
    remaining = scenario.state.scheduled_overs - scenario.state.overs_completed
    left = [max(0, limit - b.overs_bowled) for b in scenario.bowlers]

    def can_finish(after: list[int], last: int) -> bool:
        n = remaining - 1
        slots = [n if repeat else n // 2 if i == last else (n + 1) // 2 for i in range(len(after))]
        return sum(map(min, after, slots)) >= n

    return [
        left[i] > 0
        and (repeat or b.id != scenario.state.last_bowler_id)
        and can_finish([x - (j == i) for j, x in enumerate(left)], i)
        for i, b in enumerate(scenario.bowlers)
    ]


def _arrange(
    counts: Sequence[int], first: int, last: int, repeat: bool, early: Sequence[float]
) -> list[int] | None:
    left, total = list(counts), sum(counts)
    order: list[int] = []
    dead: set[tuple[int, ...]] = set()

    def place(i: int) -> bool:
        order.append(i)
        left[i] -= 1
        if len(order) == total:
            if i == last:
                return True
        else:
            key = (i, *left)
            if key not in dead:
                following = [j for j, n in enumerate(left) if n > 0 and (repeat or j != i)]
                if any(place(j) for j in sorted(following, key=lambda j: -early[j])):
                    return True
                dead.add(key)
        order.pop()
        left[i] += 1
        return False

    return order if left[first] > 0 and place(first) else None


def _best_plan(s: Situation, first: int) -> list[int] | None:
    scenario, state, model = s.scenario, s.scenario.state, s.scenario.model
    bowlers, total, n = scenario.bowlers, state.scheduled_overs, s.overs_left
    quota = [max(0, s.rules.bowling.max_overs_per_bowler - b.overs_bowled) for b in bowlers]
    rest = sum(s.timeout_after(over) for over in range(state.overs_completed + 1, total))
    slack = s.deadline - state.elapsed_seconds - rest
    need = state.target - state.runs

    sec = [b.seconds.mean + b.wickets * model.seconds_per_wicket for b in bowlers]
    sec_var = [b.seconds.sd**2 + b.wickets * model.seconds_per_wicket**2 for b in bowlers]
    runs = [b.runs.mean - (b.wickets * model.runs_lost_per_wicket * (n - 1)) / 2 for b in bowlers]
    runs_var = [b.runs.sd**2 for b in bowlers]
    halfway = [s.adjustment(b, 0, s.dew_after(n / 2)) for b in bowlers]
    spread_sec, spread_runs = model.uncertainty.seconds**2, model.uncertainty.runs**2

    def score(counts: Sequence[int], last: int, extra_runs: float) -> float:
        time, time_var, cost, cost_var = 0.0, 1.0, extra_runs, 1.0
        for i, c in enumerate(counts):
            if c == 0:
                continue
            timed = c - (i == last)
            time += timed * sec[i]
            time_var += timed * sec_var[i] + timed * timed * spread_sec
            cost += c * runs[i]
            cost_var += c * runs_var[i] + c * c * spread_runs
        on_time = float(slack >= 0) if n == 1 else _normal_cdf((slack - time) / time_var**0.5)
        sd = cost_var**0.5
        return on_time * _normal_cdf((need - 1 - cost) / sd) + (1 - on_time) * _normal_cdf(
            (need - 1 - cost - model.penalty_runs) / sd
        )

    found: list[tuple[float, tuple[int, ...], int]] = []
    counts = [int(i == first) for i in range(len(bowlers))]

    def fill(i: int, left: int) -> None:
        if i == len(bowlers):
            if left == 0:
                rough = sum(c * h for c, h in zip(counts, halfway, strict=True))
                found.extend(
                    (score(counts, last, rough), tuple(counts), last)
                    for last, c in enumerate(counts)
                    if c > 0
                )
            return
        base = counts[i]
        for k in range(min(left, quota[i] - base) + 1):
            counts[i] = base + k
            fill(i + 1, left - k)
        counts[i] = base

    fill(0, n - 1)
    found.sort(key=lambda f: -f[0])

    early = [b.dew_runs * model.dew_rise_per_over * n + b.death_runs for b in bowlers]
    best: tuple[float, list[int]] | None = None
    tried = 0
    for _, split, last in found:
        order = _arrange(split, first, last, s.rules.bowling.allow_consecutive_overs, early)
        if order is None:
            continue
        in_order = sum(
            s.adjustment(bowlers[i], state.overs_completed + 1 + k, s.dew_after(k))
            for k, i in enumerate(order)
        )
        exact = score(split, last, in_order)
        if best is None or exact > best[0]:
            best = (exact, order)
        tried += 1
        if tried >= SHORTLIST:
            break
    return best[1] if best else None


def _round(x: Floats) -> Floats:
    """JavaScript's Math.round: halves go up."""
    return np.asarray(np.floor(x + 0.5))


def _wickets(draw: Floats, mean: float, standing: NDArray[Any]) -> NDArray[np.int64]:
    p = total = math.exp(-mean)
    count = np.zeros(draw.shape, dtype=np.int64)
    for n in range(1, ALL_OUT + 1):
        count += (draw > total) & (count == n - 1) & (count < standing)
        p *= mean / n
        total += p
    return count


def _sample_range(values: Floats) -> Range:
    ordered = np.sort(values)
    low, mid, high = (float(ordered[int(q * (len(ordered) - 1))]) for q in (0.1, 0.5, 0.9))
    return Range(low=low, mid=mid, high=high)


def _group_range(per_trial: Floats) -> ProbabilityRange:
    groups = per_trial.reshape(GROUPS, PER_GROUP).mean(axis=1)
    mid = float(groups.mean())
    spread = float(((groups - mid) ** 2).sum()) / (GROUPS - 1)
    sd = math.sqrt(max(0.0, spread - mid * (1 - mid) / PER_GROUP))
    return ProbabilityRange(low=max(0.0, mid - Z80 * sd), mid=mid, high=min(1.0, mid + Z80 * sd))


def _simulate(s: Situation, plan: Sequence[int], bowler_id: str) -> Option:
    scenario, state, model = s.scenario, s.scenario.state, s.scenario.model
    luck_sec, luck_runs, luck_wkts, nudge_sec, nudge_runs = _draws()
    group = np.repeat(np.arange(GROUPS), PER_GROUP)
    runs = np.full(TRIALS, float(state.runs))
    elapsed = np.full(TRIALS, float(state.elapsed_seconds))
    wickets = np.full(TRIALS, state.wickets)
    playing = np.ones(TRIALS, dtype=bool)
    penalised = np.zeros(TRIALS, dtype=bool)
    first: tuple[Range, Range] | None = None

    for k, i in enumerate(plan):
        over, b = state.overs_completed + 1 + k, scenario.bowlers[i]
        if over == state.scheduled_overs:
            penalised = playing & (elapsed > s.deadline)
        taken = _wickets(luck_wkts[:, k], b.wickets, ALL_OUT - wickets)
        mean = (
            b.runs.mean
            + nudge_runs[group, i] * model.uncertainty.runs
            + s.adjustment(b, over, s.dew_after(k))
            + penalised * model.penalty_runs
            - (wickets - state.wickets) * model.runs_lost_per_wicket
        )
        scored = np.clip(_round(mean + b.runs.sd * luck_runs[:, k]), 0, MAX_OVER_RUNS)
        pace = b.seconds.mean + nudge_sec[group, i] * model.uncertainty.seconds
        took = np.maximum(MIN_OVER_SECONDS, _round(pace + b.seconds.sd * luck_sec[:, k]))
        took = took + taken * model.seconds_per_wicket
        if first is None:
            first = _sample_range(took), _sample_range(scored)
        runs += playing * scored
        wickets += playing * taken
        elapsed += playing * (took + s.timeout_after(over))
        playing &= (runs < state.target) & (wickets < ALL_OUT)

    assert first is not None
    won = (runs < state.target - 1) + 0.5 * (runs == state.target - 1)
    return Option(
        id=bowler_id,
        seconds=first[0],
        runs=first[1],
        penalty_risk=_group_range(penalised.astype(np.float64)),
        win_probability=_group_range(np.asarray(won, dtype=np.float64)),
        plan=[scenario.bowlers[i].id for i in plan],
    )


def forecast(scenario: Scenario, rules: Rules) -> list[Option]:
    """Every bowler who may bowl next, best win probability first."""
    s = Situation.of(scenario, rules)
    options = []
    for i, allowed in enumerate(eligible(scenario, rules)):
        plan = _best_plan(s, i) if allowed else None
        if plan:
            options.append(_simulate(s, plan, scenario.bowlers[i].id))
    return sorted(options, key=lambda o: -o.win_probability.mid)
