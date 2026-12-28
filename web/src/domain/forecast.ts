import type { ProbabilityRange, Scenario } from '../data/schemas'
import {
  bowlOver,
  deadlineOf,
  dewAfter,
  eligibilityNow,
  playOver,
  luckFor,
  openingState,
  resultOf,
  runAdjustment,
  timeoutAfter,
  type InningsState,
  type Luck,
  type PlayedOver,
  type ScenarioBowler,
} from './innings'
import { gaussian, seeded } from './random'
import type { Rules } from './rules'

export interface Range {
  low: number
  mid: number
  high: number
}

export interface Option {
  id: string
  /** For the next over alone: 8 times in 10 it lands inside the range. */
  seconds: Range
  runs: Range
  /** For the rest of the innings, if this bowler goes next and the best plan follows. */
  penaltyRisk: ProbabilityRange
  winProbability: ProbabilityRange
  plan: string[]
}

/**
 * Trials are split into groups. Each group nudges every bowler's average within the stated
 * uncertainty, so the spread between groups shows how much the answer depends on the inputs.
 */
const GROUPS = 20
const PER_GROUP = 250
export const TRIALS = GROUPS * PER_GROUP

const Z80 = 1.2816

/** Normal cumulative distribution (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
function normalCdf(x: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2)
  const tail =
    t *
    (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
    Math.exp((-x * x) / 2)
  return x >= 0 ? 1 - tail / 2 : tail / 2
}

/** An order that uses exactly these overs, or null when consecutive overs make it impossible. */
export function arrange(
  counts: readonly number[],
  first: number,
  last: number,
  allowConsecutive: boolean,
  /** Bowlers with a higher value go as early as the rules allow. */
  early: readonly number[] = counts,
): number[] | null {
  const left = [...counts]
  const total = left.reduce((a, b) => a + b, 0)
  const order: number[] = []
  const dead = new Set<string>()
  const place = (i: number): boolean => {
    order.push(i)
    left[i] = (left[i] ?? 0) - 1
    if (order.length === total) {
      if (i === last) return true
    } else {
      const key = `${i}:${left.join()}`
      if (!dead.has(key)) {
        const next = left
          .map((n, j) => [n, j] as const)
          .filter(([n, j]) => n > 0 && (allowConsecutive || j !== i))
          .sort((a, b) => (early[b[1]] ?? 0) - (early[a[1]] ?? 0))
        for (const [, j] of next) if (place(j)) return true
        dead.add(key)
      }
    }
    order.pop()
    left[i] = (left[i] ?? 0) + 1
    return false
  }
  return (left[first] ?? 0) > 0 && place(first) ? order : null
}

interface Situation {
  scenario: Scenario
  state: InningsState
  dew: number
  extraSeconds: number
  rules: Rules
}

/** Splits that look best on a rough score, before their order is worked out. */
const SHORTLIST = 60

/**
 * Best way to use the remaining overs once `first` has the next one. Every legal split between
 * bowlers gets a quick normal approximation. The best are put in order, with bowlers who suffer
 * most from dew and late hitting going early, and scored again. The simulation then measures
 * the winner properly.
 */
function bestPlan(s: Situation, first: number): number[] | null {
  const { scenario, state, dew, rules } = s
  const { bowlers, model } = scenario
  const total = scenario.state.scheduled_overs
  const n = total - state.oversCompleted
  const quota = bowlers.map((b) =>
    Math.max(0, rules.bowling.max_overs_per_bowler - (state.bowled[b.id] ?? 0)),
  )
  let rest = 0
  for (let over = state.oversCompleted + 1; over < total; over++)
    rest += timeoutAfter(scenario, over, state.timeoutTaken, rules)
  const slack = deadlineOf(scenario, s.extraSeconds, rules) - state.elapsed - rest
  const need = scenario.state.target - state.runs

  /** Without an order, dew is taken at its halfway value and late hitting is ignored. */
  const score = (counts: readonly number[], last: number, order: readonly number[] | null) => {
    let sec = 0
    let secVar = 1
    let runs = 0
    let runVar = 1
    bowlers.forEach((b, i) => {
      const c = counts[i] ?? 0
      const timed = c - (i === last ? 1 : 0)
      sec += timed * (b.seconds.mean + b.wickets * model.seconds_per_wicket)
      secVar +=
        timed * (b.seconds.sd ** 2 + b.wickets * model.seconds_per_wicket ** 2) +
        (timed * model.uncertainty.seconds) ** 2
      // A wicket slows scoring for, on average, half of the overs still to come.
      const wicketValue = (b.wickets * model.runs_lost_per_wicket * (n - 1)) / 2
      runs += c * (b.runs.mean - wicketValue)
      if (!order)
        runs +=
          c * runAdjustment(scenario, b, 0, state.wickets, dewAfter(scenario, dew, n / 2), false)
      runVar += c * b.runs.sd ** 2 + (c * model.uncertainty.runs) ** 2
    })
    order?.forEach((i, k) => {
      const b = bowlers[i]
      const over = state.oversCompleted + 1 + k
      if (b)
        runs += runAdjustment(scenario, b, over, state.wickets, dewAfter(scenario, dew, k), false)
    })
    const onTime = n === 1 ? Number(slack >= 0) : normalCdf((slack - sec) / Math.sqrt(secVar))
    const sd = Math.sqrt(runVar)
    return (
      onTime * normalCdf((need - 1 - runs) / sd) +
      (1 - onTime) * normalCdf((need - 1 - runs - model.penalty_runs) / sd)
    )
  }

  const found: { counts: number[]; last: number; score: number }[] = []
  const counts: number[] = bowlers.map((_, i) => (i === first ? 1 : 0))
  const fill = (i: number, left: number): void => {
    if (i === bowlers.length) {
      if (left > 0) return
      counts.forEach((c, last) => {
        if (c > 0) found.push({ counts: [...counts], last, score: score(counts, last, null) })
      })
      return
    }
    const base = counts[i] ?? 0
    for (let k = 0; k <= Math.min(left, (quota[i] ?? 0) - base); k++) {
      counts[i] = base + k
      fill(i + 1, left - k)
    }
    counts[i] = base
  }
  fill(0, n - 1)
  found.sort((a, b) => b.score - a.score)

  const early = bowlers.map((b) => b.dew_runs * model.dew_rise_per_over * n + b.death_runs)
  let best: { order: number[]; score: number } | null = null
  let tried = 0
  for (const { counts: c, last } of found) {
    const order = arrange(c, first, last, rules.bowling.allow_consecutive_overs, early)
    if (!order) continue
    const exact = score(c, last, order)
    if (!best || exact > best.score) best = { order, score: exact }
    if (++tried >= SHORTLIST) break
  }
  return best?.order ?? null
}

/** Shared by every option, so differences come from the bowlers and not from luck. */
const draws = (() => {
  let cache: { luck: Luck[]; nudges: { seconds: number; runs: number }[] } | undefined
  return () => {
    if (cache) return cache
    const random = seeded(20)
    cache = {
      luck: Array.from({ length: TRIALS * 20 }, () => ({
        seconds: gaussian(random),
        runs: gaussian(random),
        wickets: random(),
      })),
      nudges: Array.from({ length: GROUPS * 20 }, () => ({
        seconds: gaussian(random),
        runs: gaussian(random),
      })),
    }
    return cache
  }
})()

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** Range across groups, after removing the scatter that comes only from finite trials. */
function groupRange(groups: readonly number[]): ProbabilityRange {
  const mid = groups.reduce((a, b) => a + b, 0) / groups.length
  const spread = groups.reduce((a, g) => a + (g - mid) ** 2, 0) / (groups.length - 1)
  const sd = Math.sqrt(Math.max(0, spread - (mid * (1 - mid)) / PER_GROUP))
  return { low: clamp01(mid - Z80 * sd), mid, high: clamp01(mid + Z80 * sd) }
}

function sampleRange(values: number[]): Range {
  const sorted = Float64Array.from(values).sort()
  const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))] ?? 0
  return { low: at(0.1), mid: at(0.5), high: at(0.9) }
}

function simulate(s: Situation, plan: readonly number[]): Omit<Option, 'id' | 'plan'> {
  const { scenario, state, dew, rules } = s
  const { bowlers, model } = scenario
  const total = scenario.state.scheduled_overs
  const { target } = scenario.state
  const deadline = deadlineOf(scenario, s.extraSeconds, rules)
  const { luck, nudges } = draws()
  const dewByOver = plan.map((_, k) => dewAfter(scenario, dew, k))
  const late: number[] = []
  const wins: number[] = []
  const firstSeconds: number[] = []
  const firstRuns: number[] = []

  for (let g = 0; g < GROUPS; g++) {
    const nudged = bowlers.map((b, i): ScenarioBowler => {
      const by = nudges[g * 20 + i] ?? { seconds: 0, runs: 0 }
      return {
        ...b,
        seconds: { ...b.seconds, mean: b.seconds.mean + by.seconds * model.uncertainty.seconds },
        runs: { ...b.runs, mean: b.runs.mean + by.runs * model.uncertainty.runs },
      }
    })
    let groupLate = 0
    let groupWins = 0
    for (let t = 0; t < PER_GROUP; t++) {
      let { runs, wickets, elapsed } = state
      let penalised = false
      const row = (g * PER_GROUP + t) * 20
      for (let k = 0; k < plan.length; k++) {
        const over = state.oversCompleted + 1 + k
        // Settled as the final over starts; an innings that ends sooner has no penalty.
        if (over === total) penalised = elapsed > deadline
        const bowler = nudged[plan[k] ?? 0]
        const chance = luck[row + k]
        if (!bowler || !chance) break
        const o = bowlOver(scenario, bowler, over, wickets, dewByOver[k] ?? dew, penalised, chance)
        if (k === 0) {
          firstSeconds.push(o.seconds)
          firstRuns.push(o.runs)
        }
        runs += o.runs
        wickets += o.wickets
        elapsed += o.seconds + timeoutAfter(scenario, over, state.timeoutTaken, rules)
        if (runs >= target || wickets >= 10) break
      }
      if (penalised) groupLate++
      // A tie goes to a super over, counted here as a coin toss.
      groupWins += runs < target - 1 ? 1 : runs === target - 1 ? 0.5 : 0
    }
    late.push(groupLate / PER_GROUP)
    wins.push(groupWins / PER_GROUP)
  }
  return {
    seconds: sampleRange(firstSeconds),
    runs: sampleRange(firstRuns),
    penaltyRisk: groupRange(late),
    winProbability: groupRange(wins),
  }
}

/** Every bowler who may bowl next, best win probability first. Empty once the innings is over. */
export function forecast(
  scenario: Scenario,
  state: InningsState,
  dew: number,
  extraSeconds: number,
  rules: Rules,
): Option[] {
  if (resultOf(scenario, state)) return []
  const s: Situation = { scenario, state, dew, extraSeconds, rules }
  return eligibilityNow(scenario, state, rules)
    .flatMap((e, i) => {
      const plan = e.eligible ? bestPlan(s, i) : null
      if (!plan) return []
      return [
        { id: e.id, plan: plan.map((j) => scenario.bowlers[j]?.id ?? ''), ...simulate(s, plan) },
      ]
    })
    .sort((a, b) => b.winProbability.mid - a.winProbability.mid)
}

/** How the same innings, with the same luck, goes when the top option is always taken. */
export function modelInnings(
  scenario: Scenario,
  dewByOver: readonly number[],
  extraSeconds: number,
  seed: number,
  rules: Rules,
): PlayedOver[] {
  const played: PlayedOver[] = []
  let state = openingState(scenario)
  while (!resultOf(scenario, state)) {
    // Your innings may have ended sooner; dew then keeps building as forecast.
    const last = dewByOver.length - 1
    const dew =
      dewByOver[played.length] ??
      dewAfter(scenario, dewByOver[last] ?? scenario.state.dew, played.length - Math.max(0, last))
    const best = forecast(scenario, state, dew, extraSeconds, rules)[0]
    if (!best) throw new Error('no legal bowler')
    const over = playOver(
      scenario,
      state,
      { bowlerId: best.id, dew },
      extraSeconds,
      luckFor(seed, state.oversCompleted + 1),
      rules,
    )
    played.push(over)
    state = over.after
  }
  return played
}

/** Win probabilities closer than this are called level. */
export const TOO_CLOSE = 0.015

const about = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`

/** One plain sentence on why the model puts this option first. */
export function reasonFor(options: readonly Option[], bowlers: readonly ScenarioBowler[]): string {
  const [best, second] = options
  if (!best) return ''
  const bowlerOf = (id: string) => bowlers.find((b) => b.id === id)
  const name = (id: string) => bowlerOf(id)?.name ?? id
  if (!second) return `${name(best.id)} is the only bowler allowed to bowl this over.`
  if (best.winProbability.mid - second.winProbability.mid < TOO_CLOSE)
    return `${name(best.id)} and ${name(second.id)} are too close to call.`
  // Pace against spin is the interesting comparison, so prefer a rival of the other type.
  const rival = options.find((o) => bowlerOf(o.id)?.type !== bowlerOf(best.id)?.type) ?? second
  const quicker = Math.round(rival.seconds.mid - best.seconds.mid)
  const cheaper = Math.round(rival.runs.mid - best.runs.mid)
  const safer = Math.round((rival.penaltyRisk.mid - best.penaltyRisk.mid) * 100)
  const time =
    Math.abs(quicker) < 5
      ? 'takes about as long as'
      : `is about ${about(Math.abs(quicker), 'second')} ${quicker > 0 ? 'quicker' : 'slower'} than`
  const cost =
    cheaper === 0
      ? 'costs about the same'
      : `usually costs ${about(Math.abs(cheaper), 'run')} ${cheaper > 0 ? 'fewer' : 'more'}`
  const risk =
    Math.abs(safer) < 2
      ? 'penalty risk barely changes'
      : `penalty risk is ${about(Math.abs(safer), 'point')} ${safer > 0 ? 'lower' : 'higher'}`
  return `${name(best.id)} ${time} ${name(rival.id)} and ${cost}; ${risk}.`
}
