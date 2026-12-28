import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { missesCutoff } from '../domain/clock'
import { bowlerEligibility } from '../domain/eligibility'
import { forecast } from '../domain/forecast'
import { openingState, realResult } from '../domain/innings'
import { rules } from '../domain/rules'
import {
  insightsSchema,
  manifestSchema,
  matchSchema,
  resultsSchema,
  sampleTimesSchema,
  scenarioSchema,
} from './schemas'

const root = join(process.cwd(), 'public/data')
const read = (path: string): unknown => JSON.parse(readFileSync(join(root, path), 'utf8'))
const matches = readdirSync(join(root, 'matches')).map((f) =>
  matchSchema.parse(read(`matches/${f}`)),
)
const scenarios = readdirSync(join(root, 'scenarios')).map((f) =>
  scenarioSchema.parse(read(`scenarios/${f}`)),
)

describe('sample data', () => {
  it('lists every file in the manifest', () => {
    const manifest = manifestSchema.parse(read('manifest.json'))
    expect(manifest.matches.map((m) => m.id).sort()).toEqual(matches.map((m) => m.id).sort())
    expect(manifest.scenarios.map((s) => s.id).sort()).toEqual(scenarios.map((s) => s.id).sort())
  })

  it('flags every file named "sample" as sample data', () => {
    for (const file of [...matches, ...scenarios])
      if (file.id.startsWith('sample')) expect(file.is_sample, file.id).toBe(true)
  })

  it('flags real situations as sample data while their over times are invented', () => {
    for (const s of scenarios.filter((x) => !x.id.startsWith('sample')))
      expect(s.is_sample).toBe(s.invented !== undefined && s.invented.length > 0)
  })

  it('leaves a choice between pace and spin in every real situation', () => {
    const real = scenarios.filter((s) => !s.id.startsWith('sample'))
    expect(real.length).toBeGreaterThan(5)
    for (const s of real) {
      const options = forecast(s, openingState(s), s.state.dew, 0, rules)
      const kinds = new Set(options.map((o) => s.bowlers.find((b) => b.id === o.id)?.type))
      expect(options.length, s.id).toBeGreaterThan(2)
      expect(kinds.size, s.id).toBe(2)
    }
  })

  it('says how each real chase ended, and never for an invented one', () => {
    const ended = Object.fromEntries(scenarios.map((s) => [s.id, realResult(s)]))
    expect(ended['sample-chase']).toBeNull()
    expect(ended['mumbai-indians-2019-05-12']).toBe('Mumbai Indians won by 1 run')
    expect(ended['royal-challengers-bengaluru-2025-06-03']).toBe(
      'Royal Challengers Bengaluru won by 6 runs',
    )
    expect(ended['royal-challengers-bangalore-2023-04-10']).toBe(
      'Lucknow Super Giants won by 1 wicket',
    )
    expect(ended['kings-xi-punjab-2020-09-27']).toBe('Rajasthan Royals won by 4 wickets')
    for (const s of scenarios.filter((x) => !x.id.startsWith('sample')))
      expect(ended[s.id], s.id).not.toBeNull()
  })

  it('publishes results that hold no sample numbers', () => {
    const results = resultsSchema.parse(read('results.json'))
    expect(results.is_sample).toBe(false)
    expect(results.over_times.model === null).toBe(
      results.over_times.innings < results.over_times.innings_needed,
    )
  })

  it('never gives a real match a clock or a penalty risk it does not have', () => {
    const real = matches.filter((m) => !m.is_sample)
    expect(real.length).toBeGreaterThan(0)
    for (const over of real.flatMap((m) => m.innings).flatMap((i) => i.overs)) {
      if (over.start_seconds === null) expect(over.penalty_risk).toBeNull()
      expect(over.balls?.reduce((sum, b) => sum + b.runs, 0)).toBe(over.runs)
      expect(over.balls?.filter((b) => b.wicket).length).toBe(over.wickets)
    }
  })

  it('keeps real and sample chart figures in separate files', () => {
    expect(insightsSchema.parse(read('insights.json')).is_sample).toBe(false)
    expect(sampleTimesSchema.parse(read('sample-times.json')).is_sample).toBe(true)
  })

  it('refuses a file with no is_sample flag', () => {
    const unflagged: Record<string, unknown> = { ...scenarios[0] }
    expect(scenarioSchema.safeParse(unflagged).success).toBe(true)
    delete unflagged.is_sample
    expect(scenarioSchema.safeParse(unflagged).success).toBe(false)
  })

  it('bowls every over legally', () => {
    for (const match of matches)
      for (const innings of match.innings) {
        const load = innings.bowlers.map((b) => ({ id: b.id, oversBowled: 0 }))
        let last: string | null = null
        for (const over of innings.overs) {
          const remaining = innings.scheduled_overs - over.over + 1
          const status = bowlerEligibility(load, last, remaining, rules)
          const chosen = status.find((e) => e.id === over.bowler_id)
          expect(chosen?.eligible, `${match.id} over ${over.over}`).toBe(true)
          const bowler = load.find((b) => b.id === over.bowler_id)
          if (bowler) bowler.oversBowled++
          last = over.bowler_id
        }
      }
  })

  it('includes both an on-time and a late innings, with risk settled at the 20th', () => {
    const outcomes = matches
      .filter((m) => m.is_sample)
      .flatMap((m) => m.innings)
      .flatMap((innings) => {
        const final = innings.overs[innings.scheduled_overs - 1]
        if (!final) return []
        const clock = {
          scheduledOvers: innings.scheduled_overs,
          extraSeconds: innings.allowance_seconds,
          cutoffTest: rules.cutoff.test,
        }
        const late = missesCutoff(final.start_seconds ?? NaN, clock, rules)
        expect(final.penalty_risk?.mid).toBe(late ? 1 : 0)
        return [late]
      })
    expect(outcomes).toContain(true)
    expect(outcomes).toContain(false)
  })

  it('has scenarios whose overs add up and can be finished', () => {
    for (const { state, bowlers } of scenarios) {
      expect(bowlers.reduce((sum, b) => sum + b.overs_bowled, 0)).toBe(state.overs_completed)
      const load = bowlers.map((b) => ({ id: b.id, oversBowled: b.overs_bowled }))
      const remaining = state.scheduled_overs - state.overs_completed
      const status = bowlerEligibility(load, state.last_bowler_id, remaining, rules)
      expect(status.some((e) => e.eligible)).toBe(true)
    }
  })
})
