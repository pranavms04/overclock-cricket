import type { ClockStatus } from '../domain/clock'

export const STATUS_COLOR: Record<ClockStatus, string> = {
  safe: 'var(--color-floodlight)',
  tight: 'var(--color-amber)',
  late: 'var(--color-leather)',
}

export const STATUS_WORDS: Record<ClockStatus, string> = {
  safe: 'On schedule',
  tight: 'Cutting it close',
  late: 'Penalty',
}
