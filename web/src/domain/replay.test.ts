import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { matchSchema, type Innings } from '../data/schemas'
import { replayPoints } from './replay'
import { rules } from './rules'

const match = matchSchema.parse(
  JSON.parse(readFileSync('public/data/matches/sample-001.json', 'utf8')),
)
const innings = match.innings[0] as Innings

/** The same innings with every over lasting `seconds`. */
const paced = (seconds: number): Innings => ({
  ...innings,
  overs: innings.overs.map((o, i) => ({
    ...o,
    delays: [],
    start_seconds: i * seconds,
    end_seconds: (i + 1) * seconds,
  })),
})

describe('replayPoints', () => {
  it('adds up the score', () => {
    const last = replayPoints(innings, rules).at(-1)
    expect(last?.runs).toBe(innings.overs.reduce((n, o) => n + o.runs, 0))
    expect(last?.wickets).toBe(innings.overs.reduce((n, o) => n + o.wickets, 0))
  })

  it('measures time against the standard rate', () => {
    const points = replayPoints(paced(265), rules)
    expect(points.map((p) => p.clock?.behind).slice(0, 3)).toEqual([10, 20, 30])
  })

  it('shows a penalty in the final over only, and never as a forecast', () => {
    const late = replayPoints(paced(300), rules)
    expect(late.map((p) => p.clock?.penalised)).toEqual([...Array<boolean>(19).fill(false), true])
    expect(late.slice(0, 19).some((p) => p.clock?.status === 'late')).toBe(false)
    expect(late[18]?.clock?.status).toBe('tight')
    expect(replayPoints(paced(240), rules).some((p) => p.clock?.penalised)).toBe(false)
  })

  it('has no clock for an innings nobody timed', () => {
    const untimed = {
      ...innings,
      overs: innings.overs.map((o) => ({ ...o, start_seconds: null, end_seconds: null })),
    }
    expect(replayPoints(untimed, rules).every((p) => p.clock === null)).toBe(true)
  })
})
