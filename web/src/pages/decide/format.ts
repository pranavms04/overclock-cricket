import type { Range } from '../../domain/forecast'
import { formatClock } from '../../domain/clock'

export const percent = (p: number) => `${Math.round(p * 100)}%`

export const percentRange = ({ low, high }: Range) => {
  const [a, b] = [Math.round(low * 100), Math.round(high * 100)]
  return a === b ? `${a}%` : `${a} to ${b}%`
}
export const clockRange = ({ low, high }: Range) => `${formatClock(low)} to ${formatClock(high)}`
export const runsRange = ({ low, high }: Range) => `${low} to ${high}`
