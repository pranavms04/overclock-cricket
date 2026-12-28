import type { Rules } from './rules'

/** Most fielders allowed outside the 30-yard circle for a 1-based over number. */
export function maxFieldersOutside(
  over: number,
  scheduledOvers: number,
  penalised: boolean,
  rules: Rules,
): number {
  const f = rules.fielding
  if (penalised && over === scheduledOvers) return f.max_outside_penalty
  return over <= f.powerplay_overs ? f.max_outside_powerplay : f.max_outside_normal
}
