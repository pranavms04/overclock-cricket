import type { Innings, Over } from '../data/schemas'
import {
  clockStatus,
  inningsAllowance,
  latestFinalOverStart,
  missesCutoff,
  projectedFinalOverStart,
  ringRemaining,
  secondsBehind,
  type ClockStatus,
} from './clock'
import type { Rules } from './rules'

export interface ReplayPoint {
  over: Over
  /** Score once this over is done. */
  runs: number
  wickets: number
  /** Everything about the clock, or null when nobody has timed the innings. */
  clock: {
    taken: number
    elapsed: number
    /** Seconds behind (+) or ahead of (-) schedule. */
    behind: number
    remaining: number
    status: ClockStatus
    /** This over was bowled with one fewer fielder on the boundary. */
    penalised: boolean
  } | null
}

/** One innings as a line of points, one an over, that every part of the replay page reads. */
export function replayPoints(innings: Innings, rules: Rules): ReplayPoint[] {
  const clock = {
    scheduledOvers: innings.scheduled_overs,
    extraSeconds: innings.allowance_seconds,
    cutoffTest: rules.cutoff.test,
  }
  const allowance = inningsAllowance(clock, rules)
  let runs = 0
  let wickets = 0
  let rested = 0
  return innings.overs.map((over) => {
    runs += over.runs
    wickets += over.wickets
    rested += over.delays.filter((d) => d.type === 'timeout').reduce((sum, d) => sum + d.seconds, 0)
    const { start_seconds: start, end_seconds: end } = over
    if (start === null || end === null) return { over, runs, wickets, clock: null }
    const final = over.over === innings.scheduled_overs
    const penalised = final && missesCutoff(start, clock, rules)
    const finalStart = final ? start : projectedFinalOverStart(end, over.over, rested, clock, rules)
    return {
      over,
      runs,
      wickets,
      clock: {
        taken: end - start,
        elapsed: end,
        behind: secondsBehind(end, over.over, rested, rules),
        remaining: ringRemaining(end, allowance),
        status: clockStatus(latestFinalOverStart(clock, rules) - finalStart, penalised),
        penalised,
      },
    }
  })
}
