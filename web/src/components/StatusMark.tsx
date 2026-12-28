import type { ClockStatus } from '../domain/clock'
import { STATUS_COLOR, STATUS_WORDS } from './ringStyle'

const SHAPE: Record<ClockStatus, string> = {
  safe: 'M5 10.5 8.5 14 15 6.5',
  tight: 'M6 4h8M6 16h8M7 4c0 4 6 8 6 12M13 4c0 4-6 8-6 12',
  late: 'M6 6l8 8M14 6l-8 8',
}

/** Shape and words carry the meaning; colour only repeats it. */
export function StatusMark({
  status,
  hideWords = false,
  words = STATUS_WORDS[status],
}: {
  status: ClockStatus
  /** Keeps the words for screen readers when a figure beside the mark says the same thing. */
  hideWords?: boolean
  words?: string
}) {
  return (
    <span className="inline-flex items-center gap-2 font-display text-2xl leading-none font-semibold">
      <svg viewBox="0 0 20 20" className="size-6" aria-hidden="true">
        <circle cx={10} cy={10} r={9} fill={STATUS_COLOR[status]} />
        <path
          d={SHAPE[status]}
          fill="none"
          stroke={status === 'late' ? 'var(--color-floodlight)' : 'var(--color-night)'}
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>
      <span className={hideWords ? 'sr-only' : ''}>{words}</span>
    </span>
  )
}
