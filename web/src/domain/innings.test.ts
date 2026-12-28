import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { scenarioSchema, type Scenario } from '../data/schemas'
import { arrange, forecast, modelInnings, reasonFor } from './forecast'
import {
  ballsOf,
  bowlOver,
  deadlineOf,
  eligibilityNow,
  finalOverPenalised,
  luckFor,
  openingState,
  playInnings,
  playOver,
  resultOf,
  type InningsState,
  type Pick,
} from './innings'
import { seeded } from './random'
import { rules } from './rules'
import { decodeGame, encodeGame, type Game } from './shareLink'

const scenario: Scenario = scenarioSchema.parse(
  JSON.parse(readFileSync(join(process.cwd(), 'public/data/scenarios/sample-chase.json'), 'utf8')),
)
const start = openingState(scenario)
const bowler = (id: string) => {
  const found = scenario.bowlers.find((b) => b.id === id)
  if (!found) throw new Error(id)
  return found
}
/** Any legal innings, chosen at random. */
function randomPicks(seed: number): Pick[] {
  const random = seeded(seed)
  const picks: Pick[] = []
  let state = start
  while (!resultOf(scenario, state)) {
    const legal = eligibilityNow(scenario, state, rules).filter((e) => e.eligible)
    const id = legal[Math.floor(random() * legal.length)]?.id
    if (!id) throw new Error('stuck with no legal bowler')
    const pick = { bowlerId: id, dew: Math.round(random() * 100) / 100 }
    picks.push(pick)
    state = playOver(scenario, state, pick, 0, luckFor(seed, state.oversCompleted + 1), rules).after
  }
  return picks
}

describe('playing an innings', () => {
  it('never gets stuck, never breaks a bowling rule and always reaches a result', () => {
    for (let seed = 0; seed < 300; seed++) {
      const played = playInnings(scenario, randomPicks(seed), 0, seed, rules)
      const end = played[played.length - 1]?.after
      if (!end) throw new Error('nothing played')
      expect(resultOf(scenario, end)).not.toBeNull()
      expect(Math.max(...Object.values(end.bowled))).toBeLessThanOrEqual(4)
      expect(end.wickets).toBeLessThanOrEqual(10)
      expect(end.runs).toBeLessThanOrEqual(scenario.state.target)
      played.forEach((o, i) => {
        expect(o.bowlerId).not.toBe(played[i - 1]?.bowlerId ?? scenario.state.last_bowler_id)
        // The penalty belongs to the last over alone.
        if (o.over < scenario.state.scheduled_overs) expect(o.penalised).toBe(false)
      })
    }
  })

  it('refuses an illegal bowler', () => {
    const illegal = [{ bowlerId: scenario.state.last_bowler_id ?? '', dew: 0 }]
    expect(() => playInnings(scenario, illegal, 0, 1, rules)).toThrow(/may not bowl/)
  })

  it('penalises the final over one second past the limit, and extra time lifts it', () => {
    const deadline = deadlineOf(scenario, 0, rules)
    const at = (elapsed: number): InningsState => ({ ...start, oversCompleted: 19, elapsed })
    expect(finalOverPenalised(scenario, at(deadline), 0, rules)).toBe(false)
    expect(finalOverPenalised(scenario, at(deadline + 1), 0, rules)).toBe(true)
    expect(finalOverPenalised(scenario, at(deadline + 1), 30, rules)).toBe(false)
    expect(
      finalOverPenalised(scenario, { ...at(deadline + 1), oversCompleted: 18 }, 0, rules),
    ).toBe(false)
  })

  it('charges the penalty and dew in runs, and wickets in time', () => {
    const even = { seconds: 0, runs: 0, wickets: 0 }
    const dry = bowlOver(scenario, bowler('voss'), 13, 3, 0, false, even)
    expect(bowlOver(scenario, bowler('voss'), 13, 3, 1, false, even).runs).toBeGreaterThan(dry.runs)
    expect(bowlOver(scenario, bowler('voss'), 13, 3, 0, true, even).runs - dry.runs).toBe(
      scenario.model.penalty_runs,
    )
    const wicket = bowlOver(scenario, bowler('voss'), 13, 3, 0, false, { ...even, wickets: 0.9 })
    expect(wicket.wickets).toBe(1)
    expect(wicket.seconds - dry.seconds).toBe(scenario.model.seconds_per_wicket)
  })

  it('takes the second time-out once', () => {
    for (let seed = 0; seed < 50; seed++) {
      const played = playInnings(scenario, randomPicks(seed), 0, seed, rules)
      const end = played[played.length - 1]?.after
      if (end && end.oversCompleted > scenario.model.timeout_after_over)
        expect(end.timeoutTaken).toBe(rules.innings.timeout_seconds)
    }
  })

  it('shows balls that add up to the over', () => {
    for (let seed = 0; seed < 100; seed++)
      for (const over of playInnings(scenario, randomPicks(seed), 0, seed, rules)) {
        const balls = ballsOf(over, seed)
        expect(balls).toHaveLength(6)
        expect(balls.reduce((n, b) => n + b.runs, 0)).toBe(over.runs)
        expect(balls.filter((b) => b.wicket)).toHaveLength(over.wickets)
        expect(Math.max(...balls.map((b) => b.runs))).toBeLessThanOrEqual(6)
      }
  })

  it('counts one short of the target as a tie', () => {
    const end = { ...start, oversCompleted: 20 }
    const { target } = scenario.state
    expect(resultOf(scenario, { ...end, runs: target - 2 })).toBe('won')
    expect(resultOf(scenario, { ...end, runs: target - 1 })).toBe('tied')
    expect(resultOf(scenario, { ...start, runs: target })).toBe('lost')
  })
})

describe('forecast', () => {
  const at = (change: Partial<InningsState>, dew = 0.3, extra = 0) =>
    forecast(scenario, { ...start, ...change }, dew, extra, rules)
  const get = (options: ReturnType<typeof at>, id: string) => {
    const found = options.find((o) => o.id === id)
    if (!found) throw new Error(id)
    return found
  }

  it('offers exactly the eligible bowlers, best first, with ordered ranges', () => {
    const options = at({})
    const legal = eligibilityNow(scenario, start, rules).filter((e) => e.eligible)
    expect(options.map((o) => o.id).sort()).toEqual(legal.map((e) => e.id).sort())
    const wins = options.map((o) => o.winProbability.mid)
    expect(wins).toEqual([...wins].sort((a, b) => b - a))
    for (const o of options)
      for (const r of [o.seconds, o.runs, o.penaltyRisk, o.winProbability]) {
        expect(r.low).toBeLessThanOrEqual(r.mid)
        expect(r.mid).toBeLessThanOrEqual(r.high)
      }
  })

  it('plans only legal innings', () => {
    for (const { plan } of at({})) {
      const picks = plan.map((bowlerId) => ({ bowlerId, dew: 0 }))
      // A huge target keeps the innings alive to the last over.
      const long = { ...scenario, state: { ...scenario.state, target: 999 } }
      const wicketless = { ...long, bowlers: long.bowlers.map((b) => ({ ...b, wickets: 0.001 })) }
      expect(playInnings(wicketless, picks, 0, 1, rules)).toHaveLength(8)
    }
  })

  it('gives the same answer twice', () => {
    expect(at({})).toEqual(at({}))
  })

  it('moves the right way with time, extra time, dew and score', () => {
    const base = get(at({}), 'voss')
    expect(get(at({ elapsed: start.elapsed + 120 }), 'voss').penaltyRisk.mid).toBeGreaterThan(
      base.penaltyRisk.mid,
    )
    expect(get(at({}, 0.3, 300), 'voss').penaltyRisk.mid).toBeLessThan(base.penaltyRisk.mid)
    expect(get(at({}, 0.9), 'voss').winProbability.mid).toBeLessThan(base.winProbability.mid)
    expect(get(at({ runs: start.runs + 15 }), 'voss').winProbability.mid).toBeLessThan(
      base.winProbability.mid,
    )
  })

  it('is certain about the penalty once the final over is due', () => {
    const final = { oversCompleted: 19, bowled: { ...start.bowled, ives: 3 }, runs: 160 }
    const deadline = deadlineOf(scenario, 0, rules)
    expect(at({ ...final, elapsed: deadline })[0]?.penaltyRisk).toEqual({ low: 0, mid: 0, high: 0 })
    expect(at({ ...final, elapsed: deadline + 1 })[0]?.penaltyRisk.mid).toBe(1)
  })

  it('agrees with innings played out by hand', () => {
    // Follow one plan with fresh luck and compare the win rate with the forecast.
    const option = get(at({}), 'voss')
    let wins = 0
    const games = 4000
    for (let seed = 0; seed < games; seed++) {
      let state = start
      for (const [k, bowlerId] of option.plan.entries()) {
        const dew = Math.min(1, 0.3 + k * scenario.model.dew_rise_per_over)
        const luck = luckFor(seed, state.oversCompleted + 1)
        state = playOver(scenario, state, { bowlerId, dew }, 0, luck, rules).after
        if (resultOf(scenario, state)) break
      }
      const result = resultOf(scenario, state)
      wins += result === 'won' ? 1 : result === 'tied' ? 0.5 : 0
    }
    expect(Math.abs(wins / games - option.winProbability.mid)).toBeLessThan(0.04)
  })

  it('explains itself in one sentence and admits a close call', () => {
    const options = at({})
    expect(reasonFor(options, scenario.bowlers)).toMatch(/^L\. Voss is about .*penalty risk .*\.$/)
    const [first] = options
    if (!first) throw new Error('no options')
    expect(reasonFor([first, { ...first, id: 'penn' }], scenario.bowlers)).toMatch(/too close/)
    expect(reasonFor([first], scenario.bowlers)).toMatch(/only bowler/)
  })

  it('arranges overs without repeats, or says it cannot', () => {
    expect(arrange([2, 1], 0, 0, false)).toEqual([0, 1, 0])
    expect(arrange([2, 1], 0, 1, false)).toBeNull()
    expect(arrange([2, 1], 0, 1, true)).toEqual([0, 0, 1])
  })

  it('plays the model’s innings to a finish', () => {
    const played = modelInnings(scenario, [], 0, 3, rules)
    const end = played[played.length - 1]
    expect(end && resultOf(scenario, end.after)).not.toBeNull()
  })
})

describe('share links', () => {
  const decode = (text: string) => decodeGame(new URLSearchParams(text), scenario, rules)

  it('survive a round trip', () => {
    for (let seed = 0; seed < 50; seed++) {
      const game: Game = { seed, extraSeconds: (seed % 5) * 30, picks: randomPicks(seed) }
      expect(decode(encodeGame(scenario.id, game))).toEqual(game)
    }
  })

  it.each([
    ['no seed', 'o=ives.40'],
    ['a silly seed', 's=1e9'],
    ['too much extra time', 's=1&x=9999'],
    ['an unknown bowler', 's=1&o=nobody.10'],
    ['a repeated bowler', 's=1&o=ives.10_ives.10'],
    ['impossible dew', 's=1&o=ives.900'],
    ['missing dew', 's=1&o=ives'],
  ])('reject %s', (_, text) => {
    expect(decode(text)).toBeNull()
  })
})
