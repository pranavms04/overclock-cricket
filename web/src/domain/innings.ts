import type { Scenario } from '../data/schemas'
import { inningsAllowance, latestFinalOverStart, missesCutoff, type InningsClock } from './clock'
import { bowlerEligibility } from './eligibility'
import { gaussian, seeded } from './random'
import type { Rules } from './rules'

export type ScenarioBowler = Scenario['bowlers'][number]

/** Everything that changes from over to over. */
export interface InningsState {
  oversCompleted: number
  runs: number
  wickets: number
  elapsed: number
  timeoutTaken: number
  lastBowlerId: string | null
  /** Overs bowled, by bowler id. */
  bowled: Readonly<Record<string, number>>
}

/** Chance for one over: the same draws can be applied to any bowler, so comparisons are fair. */
export interface Luck {
  seconds: number
  runs: number
  /** 0 to 1; high means wickets. */
  wickets: number
}

export interface OverOutcome {
  seconds: number
  runs: number
  wickets: number
}

export interface Pick {
  bowlerId: string
  /** Dew when the over was bowled, 0 to 1. */
  dew: number
}

export interface PlayedOver extends OverOutcome {
  over: number
  bowlerId: string
  /** The over was bowled with one fewer fielder allowed on the boundary. */
  penalised: boolean
  before: InningsState
  after: InningsState
}

/** Shortest plausible over, so a wild draw can never run the clock backwards. */
const MIN_OVER_SECONDS = 120
/** Six sixes. */
const MAX_OVER_RUNS = 36
const ALL_OUT = 10

export const openingState = ({ state, bowlers }: Scenario): InningsState => ({
  oversCompleted: state.overs_completed,
  runs: state.runs,
  wickets: state.wickets,
  elapsed: state.elapsed_seconds,
  timeoutTaken: state.timeout_seconds_taken,
  lastBowlerId: state.last_bowler_id,
  bowled: Object.fromEntries(bowlers.map((b) => [b.id, b.overs_bowled])),
})

export const inningsClock = (
  { state }: Scenario,
  extraSeconds: number,
  rules: Rules,
): InningsClock => ({
  scheduledOvers: state.scheduled_overs,
  extraSeconds: state.allowance_seconds + extraSeconds,
  cutoffTest: rules.cutoff.test,
})

export const allowanceOf = (scenario: Scenario, extraSeconds: number, rules: Rules) =>
  inningsAllowance(inningsClock(scenario, extraSeconds, rules), rules)
export const deadlineOf = (scenario: Scenario, extraSeconds: number, rules: Rules) =>
  latestFinalOverStart(inningsClock(scenario, extraSeconds, rules), rules)

export function eligibilityNow(scenario: Scenario, state: InningsState, rules: Rules) {
  return bowlerEligibility(
    scenario.bowlers.map((b) => ({ id: b.id, oversBowled: state.bowled[b.id] ?? 0 })),
    state.lastBowlerId,
    scenario.state.scheduled_overs - state.oversCompleted,
    rules,
  )
}

/** The penalty bites in the final over only, and is settled the moment that over starts. */
export function finalOverPenalised(
  scenario: Scenario,
  state: InningsState,
  extraSeconds: number,
  rules: Rules,
): boolean {
  return (
    state.oversCompleted === scenario.state.scheduled_overs - 1 &&
    missesCutoff(state.elapsed, inningsClock(scenario, extraSeconds, rules), rules)
  )
}

export type Result = 'won' | 'lost' | 'tied'

/** From the bowling side's point of view; null while the innings is still going. */
export function resultOf(scenario: Scenario, state: InningsState): Result | null {
  const { target, scheduled_overs } = scenario.state
  if (state.runs >= target) return 'lost'
  if (state.wickets < ALL_OUT && state.oversCompleted < scheduled_overs) return null
  return state.runs === target - 1 ? 'tied' : 'won'
}

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`

/** How the real match ended, or null for an invented one. */
export function realResult(scenario: Scenario): string | null {
  const { real_score: score, batting_team, bowling_team, state } = scenario
  if (!score) return null
  if (score.runs >= state.target)
    return `${batting_team} won by ${count(ALL_OUT - score.wickets, 'wicket')}`
  const margin = state.target - 1 - score.runs
  return margin === 0 ? 'Scores finished level' : `${bowling_team} won by ${count(margin, 'run')}`
}

/** Average extra runs that do not depend on luck. */
export function runAdjustment(
  scenario: Scenario,
  bowler: ScenarioBowler,
  over: number,
  wicketsDown: number,
  dew: number,
  penalised: boolean,
): number {
  const m = scenario.model
  return (
    dew * bowler.dew_runs +
    (over >= m.death_from_over ? bowler.death_runs : 0) +
    (penalised ? m.penalty_runs : 0) -
    (wicketsDown - scenario.state.wickets) * m.runs_lost_per_wicket
  )
}

/** Dew `overs` from now if it keeps building at the scenario's rate. */
export const dewAfter = (scenario: Scenario, dew: number, overs: number): number =>
  Math.min(1, dew + scenario.model.dew_rise_per_over * overs)

/** Poisson count for a uniform draw, capped by the wickets still standing. */
function wicketsFrom(draw: number, mean: number, standing: number): number {
  let p = Math.exp(-mean)
  let total = p
  let n = 0
  while (draw > total && n < standing) {
    n++
    p *= mean / n
    total += p
  }
  return n
}

/** One over. The simulator and the playable innings both use this, so they cannot disagree. */
export function bowlOver(
  scenario: Scenario,
  bowler: ScenarioBowler,
  over: number,
  wicketsDown: number,
  dew: number,
  penalised: boolean,
  luck: Luck,
): OverOutcome {
  const wickets = wicketsFrom(luck.wickets, bowler.wickets, ALL_OUT - wicketsDown)
  const mean = bowler.runs.mean + runAdjustment(scenario, bowler, over, wicketsDown, dew, penalised)
  return {
    wickets,
    runs: Math.min(MAX_OVER_RUNS, Math.max(0, Math.round(mean + bowler.runs.sd * luck.runs))),
    seconds:
      Math.max(
        MIN_OVER_SECONDS,
        Math.round(bowler.seconds.mean + bowler.seconds.sd * luck.seconds),
      ) +
      wickets * scenario.model.seconds_per_wicket,
  }
}

/** Time-out still owed after this over, if this is where it falls. */
export const timeoutAfter = (
  scenario: Scenario,
  over: number,
  timeoutTaken: number,
  rules: Rules,
): number =>
  over === scenario.model.timeout_after_over
    ? Math.max(0, rules.innings.timeout_seconds - timeoutTaken)
    : 0

export function playOver(
  scenario: Scenario,
  before: InningsState,
  pick: Pick,
  extraSeconds: number,
  luck: Luck,
  rules: Rules,
): PlayedOver {
  const bowler = scenario.bowlers.find((b) => b.id === pick.bowlerId)
  const allowed = eligibilityNow(scenario, before, rules).find((e) => e.id === pick.bowlerId)
  if (!bowler || !allowed?.eligible)
    throw new Error(`${pick.bowlerId} may not bowl over ${before.oversCompleted + 1}`)
  const over = before.oversCompleted + 1
  const penalised = finalOverPenalised(scenario, before, extraSeconds, rules)
  const outcome = bowlOver(scenario, bowler, over, before.wickets, pick.dew, penalised, luck)
  // The innings stops at the winning run.
  const runs = Math.min(outcome.runs, scenario.state.target - before.runs)
  const after: InningsState = {
    oversCompleted: over,
    runs: before.runs + runs,
    wickets: before.wickets + outcome.wickets,
    elapsed: before.elapsed + outcome.seconds,
    timeoutTaken: before.timeoutTaken,
    lastBowlerId: bowler.id,
    bowled: { ...before.bowled, [bowler.id]: (before.bowled[bowler.id] ?? 0) + 1 },
  }
  if (resultOf(scenario, after) === null) {
    const rest = timeoutAfter(scenario, over, before.timeoutTaken, rules)
    after.elapsed += rest
    after.timeoutTaken += rest
  }
  return { ...outcome, runs, over, bowlerId: bowler.id, penalised, before, after }
}

/** Repeatable luck for one over of one innings. */
export function luckFor(seed: number, over: number): Luck {
  const random = seeded(seed * 100 + over)
  return { seconds: gaussian(random), runs: gaussian(random), wickets: random() }
}

/** Replays a list of picks. Throws if any of them breaks a bowling rule. */
export function playInnings(
  scenario: Scenario,
  picks: readonly Pick[],
  extraSeconds: number,
  seed: number,
  rules: Rules,
): PlayedOver[] {
  const played: PlayedOver[] = []
  let state = openingState(scenario)
  for (const pick of picks) {
    if (resultOf(scenario, state)) throw new Error('the innings is already over')
    const next = playOver(
      scenario,
      state,
      pick,
      extraSeconds,
      luckFor(seed, state.oversCompleted + 1),
      rules,
    )
    played.push(next)
    state = next.after
  }
  return played
}

export interface BallResult {
  runs: number
  wicket: boolean
}

/** Spreads an over's runs and wickets across six balls, for display only. */
export function ballsOf(
  over: { over: number; runs: number; wickets: number },
  seed: number,
): BallResult[] {
  const random = seeded(seed * 100 + over.over + 50)
  const balls = Array.from({ length: 6 }, () => ({ runs: 0, wicket: false }))
  const pickFrom = (list: typeof balls) => list[Math.floor(random() * list.length)]
  for (let i = 0; i < over.wickets; i++) {
    const ball = pickFrom(balls.filter((b) => !b.wicket))
    if (ball) ball.wicket = true
  }
  let left = over.runs
  const scoring = balls.filter((b) => !b.wicket)
  for (;;) {
    const ball = pickFrom(scoring.filter((b) => b.runs === 0))
    if (!ball || left < 4 || random() > 0.2 + left / 20) break
    ball.runs = left >= 6 && random() < 0.35 ? 6 : 4
    left -= ball.runs
  }
  while (left > 0) {
    // Ones and twos first; anything goes only when the over is too expensive for that.
    const ball =
      pickFrom(scoring.filter((b) => b.runs < 3)) ??
      pickFrom(scoring.filter((b) => b.runs < 6)) ??
      pickFrom(balls.filter((b) => b.runs < 6))
    if (!ball) break
    ball.runs++
    left--
  }
  return balls
}
