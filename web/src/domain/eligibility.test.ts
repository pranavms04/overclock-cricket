import { describe, expect, it } from 'vitest'
import {
  bowlerEligibility,
  canFinishInnings,
  type BowlerLoad,
  type Eligibility,
} from './eligibility'
import { rules } from './rules'

const loads = (...overs: number[]): BowlerLoad[] =>
  overs.map((oversBowled, i) => ({ id: `b${i}`, oversBowled }))

/** Slow but obviously correct: try every order. */
function bruteForce(bowlers: BowlerLoad[], last: string | null, remaining: number): boolean {
  if (remaining === 0) return true
  return bowlers.some(
    (b) =>
      b.id !== last &&
      b.oversBowled < 4 &&
      bruteForce(
        bowlers.map((o) => (o === b ? { ...o, oversBowled: o.oversBowled + 1 } : o)),
        b.id,
        remaining - 1,
      ),
  )
}

describe('bowler eligibility', () => {
  it('blocks a bowler who has used four overs', () => {
    const [first] = bowlerEligibility(loads(4, 0, 0, 0, 0, 0), null, 4, rules)
    expect(first).toMatchObject({ eligible: false, reason: 'quota_used', oversLeft: 0 })
  })
  it('blocks back-to-back overs', () => {
    const result = bowlerEligibility(loads(1, 0, 0, 0, 0, 0), 'b0', 19, rules)
    expect(result[0]).toMatchObject({ eligible: false, reason: 'bowled_last_over', oversLeft: 3 })
    expect(result[1]?.eligible).toBe(true)
  })
  it('blocks a choice that strands the innings', () => {
    // Three overs left: b0 has two, b1 has one. Only b0, b1, b0 works.
    const result = bowlerEligibility(loads(2, 3, 4, 4, 4), 'b4', 3, rules)
    expect(result[0]?.eligible).toBe(true)
    expect(result[1]?.reason).toBe('leaves_no_legal_finish')
  })
  it('offers nobody once the innings is over', () => {
    expect(bowlerEligibility(loads(0, 0), null, 0, rules).some((e) => e.eligible)).toBe(false)
  })
})

describe('canFinishInnings', () => {
  it('agrees with trying every order, for all small cases', () => {
    let checked = 0
    for (let a = 0; a <= 4; a++)
      for (let b = 0; b <= 4; b++)
        for (let c = 0; c <= 4; c++)
          for (const last of [null, 'b0', 'b1', 'b2'])
            for (let remaining = 0; remaining <= 7; remaining++) {
              const bowlers = loads(a, b, c)
              const label = `${a}${b}${c} last=${last} remaining=${remaining}`
              expect(canFinishInnings(bowlers, last, remaining, rules), label).toBe(
                bruteForce(bowlers, last, remaining),
              )
              checked++
            }
    expect(checked).toBe(5 * 5 * 5 * 4 * 8)
  })

  it('never strands a full innings, whatever legal choices are made', () => {
    for (let seed = 0; seed < 300; seed++) {
      const bowlers = loads(0, 0, 0, 0, 0)
      let last: string | null = null
      for (let over = 0; over < 20; over++) {
        const legal: Eligibility[] = bowlerEligibility(bowlers, last, 20 - over, rules).filter(
          (e) => e.eligible,
        )
        expect(legal.length).toBeGreaterThan(0)
        const pick = legal[(seed * 7 + over * (seed % 5) + over) % legal.length]
        const bowler = bowlers.find((b) => b.id === pick?.id)
        if (!bowler) throw new Error('unreachable')
        bowler.oversBowled++
        last = bowler.id
      }
      expect(bowlers.map((b) => b.oversBowled)).toEqual([4, 4, 4, 4, 4])
    }
  })
})
