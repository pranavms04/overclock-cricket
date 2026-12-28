import type { CutoffTest, Rules } from './rules'

export type ClockStatus = 'safe' | 'tight' | 'late'

/** Display choice, not a league rule: below this much slack the ring turns amber. */
export const TIGHT_BUFFER_SECONDS = 120

export interface InningsClock {
  /** Overs this innings is scheduled for, after any reduction. */
  scheduledOvers: number
  /** Extra time granted by the umpires. */
  extraSeconds: number
  cutoffTest: CutoffTest
}

/** Total time allowed, including time-outs and any umpires' extra time. */
export function inningsAllowance(clock: InningsClock, rules: Rules): number {
  const { scheduled_overs, play_seconds, timeout_seconds, seconds_per_over_lost } = rules.innings
  if (
    !Number.isInteger(clock.scheduledOvers) ||
    clock.scheduledOvers < 1 ||
    clock.scheduledOvers > scheduled_overs
  ) {
    throw new RangeError(`scheduledOvers must be a whole number from 1 to ${scheduled_overs}`)
  }
  const oversLost = scheduled_overs - clock.scheduledOvers
  return play_seconds + timeout_seconds - oversLost * seconds_per_over_lost + clock.extraSeconds
}

/**
 * Latest second at which the final over can start without a penalty.
 *
 * The fielding restriction applies during the final over, so it has to be decided
 * before that over begins. Under "end_of_20th" we therefore reserve one over's worth
 * of time: the over must start early enough to finish by the limit at the standard rate.
 */
export function latestFinalOverStart(clock: InningsClock, rules: Rules): number {
  const allowance = inningsAllowance(clock, rules)
  return clock.cutoffTest === 'start_of_20th'
    ? allowance
    : allowance - rules.innings.seconds_per_over_lost
}

/** Exactly on the limit is on time; one second past it is a penalty. */
export function missesCutoff(finalOverStart: number, clock: InningsClock, rules: Rules): boolean {
  return finalOverStart > latestFinalOverStart(clock, rules)
}

/**
 * Seconds behind (+) or ahead of (-) the standard over rate after `oversCompleted`.
 * Time-outs already taken are added to the schedule so they never count as slowness.
 */
export function secondsBehind(
  elapsed: number,
  oversCompleted: number,
  timeoutTaken: number,
  rules: Rules,
): number {
  return elapsed - (oversCompleted * rules.innings.seconds_per_over_lost + timeoutTaken)
}

/** When the final over would start if the remaining overs ran at the standard rate. */
export function projectedFinalOverStart(
  elapsed: number,
  oversCompleted: number,
  timeoutTaken: number,
  clock: InningsClock,
  rules: Rules,
): number {
  const oversBeforeFinal = Math.max(0, clock.scheduledOvers - 1 - oversCompleted)
  const timeoutLeft =
    oversBeforeFinal > 0 ? Math.max(0, rules.innings.timeout_seconds - timeoutTaken) : 0
  return elapsed + oversBeforeFinal * rules.innings.seconds_per_over_lost + timeoutLeft
}

/** Slack is the time between the (projected) final over start and its deadline. */
export function clockStatus(slackSeconds: number, missed: boolean): ClockStatus {
  // Red is reserved for a penalty that has happened, never for a forecast.
  if (missed) return 'late'
  return slackSeconds < TIGHT_BUFFER_SECONDS ? 'tight' : 'safe'
}

/** Share of the allowance still unburnt, from 1 (full rope) to 0. */
export function ringRemaining(elapsed: number, allowance: number): number {
  return Math.min(1, Math.max(0, 1 - elapsed / allowance))
}

export function formatClock(totalSeconds: number): string {
  const rounded = Math.round(Math.abs(totalSeconds))
  const text = `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`
  return totalSeconds < 0 && rounded > 0 ? `−${text}` : text
}
