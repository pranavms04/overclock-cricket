import { describe, expect, it } from 'vitest'
import {
  clockStatus,
  formatClock,
  inningsAllowance,
  latestFinalOverStart,
  missesCutoff,
  projectedFinalOverStart,
  ringRemaining,
  secondsBehind,
  type InningsClock,
} from './clock'
import { rules, rulesSchema } from './rules'

const full: InningsClock = { scheduledOvers: 20, extraSeconds: 0, cutoffTest: 'start_of_20th' }

describe('innings allowance', () => {
  it('is 90 minutes for a full innings', () => {
    expect(inningsAllowance(full, rules)).toBe(90 * 60)
  })
  it('loses 4:15 for each over lost', () => {
    expect(inningsAllowance({ ...full, scheduledOvers: 15 }, rules)).toBe(5400 - 5 * 255)
  })
  it("adds umpires' extra time", () => {
    expect(inningsAllowance({ ...full, extraSeconds: 90 }, rules)).toBe(5490)
  })
  it.each([0, 21, 12.5])('rejects %s scheduled overs', (scheduledOvers) => {
    expect(() => inningsAllowance({ ...full, scheduledOvers }, rules)).toThrow(RangeError)
  })
})

describe('cut-off', () => {
  it('start_of_20th: on the limit is on time, one second later is not', () => {
    expect(missesCutoff(5400, full, rules)).toBe(false)
    expect(missesCutoff(5401, full, rules)).toBe(true)
  })
  it('end_of_20th: keeps one over in reserve', () => {
    const clock: InningsClock = { ...full, cutoffTest: 'end_of_20th' }
    expect(latestFinalOverStart(clock, rules)).toBe(5145)
    expect(missesCutoff(5145, clock, rules)).toBe(false)
    expect(missesCutoff(5146, clock, rules)).toBe(true)
  })
  it('extra time moves the deadline', () => {
    expect(missesCutoff(5450, { ...full, extraSeconds: 60 }, rules)).toBe(false)
  })
})

describe('pace against schedule', () => {
  it('does not count time-outs as slowness', () => {
    expect(secondsBehind(10 * 255 + 150, 10, 150, rules)).toBe(0)
    expect(secondsBehind(10 * 255 + 190, 10, 150, rules)).toBe(40)
  })
  it('projects a standard-rate innings to start the last over 4:15 inside the limit', () => {
    expect(projectedFinalOverStart(0, 0, 0, full, rules)).toBe(5145)
    expect(projectedFinalOverStart(5200, 19, 300, full, rules)).toBe(5200)
  })
})

describe('ring', () => {
  it('goes amber under two minutes of slack and red only once missed', () => {
    expect(clockStatus(120, false)).toBe('safe')
    expect(clockStatus(119, false)).toBe('tight')
    expect(clockStatus(-30, false)).toBe('tight')
    expect(clockStatus(-30, true)).toBe('late')
  })
  it('clamps to a full or empty rope', () => {
    expect(ringRemaining(0, 5400)).toBe(1)
    expect(ringRemaining(2700, 5400)).toBe(0.5)
    expect(ringRemaining(6000, 5400)).toBe(0)
  })
  it('formats clocks', () => {
    expect(formatClock(5400)).toBe('90:00')
    expect(formatClock(-65)).toBe('−1:05')
    expect(formatClock(59.7)).toBe('1:00')
    expect(formatClock(-0.2)).toBe('0:00')
  })
})

describe('rules config', () => {
  it('rejects a cut-off test that is not an option', () => {
    const bad = { ...rules, cutoff: { test: 'end_of_20th', options: ['start_of_20th'] } }
    expect(rulesSchema.safeParse(bad).success).toBe(false)
  })
  it('carries the verification notice', () => {
    expect(rules.notice).toMatch(/verify against the official playing conditions/i)
  })
})
