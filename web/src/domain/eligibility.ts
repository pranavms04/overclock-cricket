import type { Rules } from './rules'

export type IneligibleReason = 'quota_used' | 'bowled_last_over' | 'leaves_no_legal_finish'

export interface BowlerLoad {
  id: string
  oversBowled: number
}

export interface Eligibility {
  id: string
  oversLeft: number
  eligible: boolean
  reason: IneligibleReason | null
}

export const INELIGIBLE_TEXT: Record<IneligibleReason, string> = {
  quota_used: 'All overs used',
  bowled_last_over: 'Bowled the last over',
  leaves_no_legal_finish: 'Would leave no legal way to finish the innings',
}

const oversLeft = (b: BowlerLoad, rules: Rules) =>
  Math.max(0, rules.bowling.max_overs_per_bowler - b.oversBowled)

/**
 * Can the remaining overs be filled legally?
 *
 * With no consecutive overs, one bowler can fill at most every other slot: ceil(n / 2),
 * or floor(n / 2) if they bowled the over just gone. If those capped quotas cover the
 * remaining overs, a legal order always exists.
 */
export function canFinishInnings(
  bowlers: readonly BowlerLoad[],
  lastBowlerId: string | null,
  oversRemaining: number,
  rules: Rules,
): boolean {
  const capacity = bowlers.reduce((sum, b) => {
    const left = oversLeft(b, rules)
    if (rules.bowling.allow_consecutive_overs) return sum + left
    const slots =
      b.id === lastBowlerId ? Math.floor(oversRemaining / 2) : Math.ceil(oversRemaining / 2)
    return sum + Math.min(left, slots)
  }, 0)
  return capacity >= oversRemaining
}

/** Who may bowl the next over, and why not when they may not. */
export function bowlerEligibility(
  bowlers: readonly BowlerLoad[],
  lastBowlerId: string | null,
  oversRemaining: number,
  rules: Rules,
): Eligibility[] {
  return bowlers.map((b) => {
    const left = oversLeft(b, rules)
    let reason: IneligibleReason | null = null
    if (left === 0) reason = 'quota_used'
    else if (!rules.bowling.allow_consecutive_overs && b.id === lastBowlerId)
      reason = 'bowled_last_over'
    else {
      const after = bowlers.map((o) =>
        o.id === b.id ? { ...o, oversBowled: o.oversBowled + 1 } : o,
      )
      if (!canFinishInnings(after, b.id, oversRemaining - 1, rules))
        reason = 'leaves_no_legal_finish'
    }
    return { id: b.id, oversLeft: left, eligible: reason === null && oversRemaining > 0, reason }
  })
}
