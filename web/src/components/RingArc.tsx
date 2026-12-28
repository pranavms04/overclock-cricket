import type { ClockStatus } from '../domain/clock'
import { STATUS_COLOR } from './ringStyle'

interface RingArcProps {
  radius: number
  width: number
  /** 1 is a full rope, 0 is burnt out. */
  remaining: number
  /** Rope left after the over being previewed: that stretch is drawn dashed. */
  after?: number
  status: ClockStatus
}

/** Dark gaps from `start` for `length` degrees, one degree on and one off. */
function previewDashes(start: number, length: number): string {
  const gaps = Math.max(1, Math.round(length / 2))
  const pairs = Array.from({ length: gaps }, () => '1 1').join(' ')
  // A zero-length dash first, so the pattern begins with the blank run up to `start`.
  return `0 ${start} ${pairs} 0 ${360 - start - gaps * 2}`
}

/**
 * The boundary rope as a clock: an SVG group centred on 0,0. It burns clockwise from
 * the top. Once the penalty lands the whole rope turns red.
 */
export function RingArc({ radius, width, remaining, after = remaining, status }: RingArcProps) {
  const lit = status === 'late' ? 100 : remaining * 100
  const angle = (1 - remaining) * 2 * Math.PI - Math.PI / 2
  const color = STATUS_COLOR[status]
  return (
    <g fill="none">
      <circle r={radius} stroke="var(--color-line)" strokeWidth={width * 0.5} />
      {lit > 0 && (
        <circle
          className="ring-burn"
          r={radius}
          stroke={color}
          strokeWidth={width}
          pathLength={100}
          // A full rope is drawn undashed, otherwise a seam shows at the top.
          strokeDasharray={lit === 100 ? undefined : `${lit} 100`}
          strokeDashoffset={lit === 100 ? undefined : lit - 100}
          transform="rotate(-90)"
        />
      )}
      {status !== 'late' && after < remaining && (
        <circle
          r={radius}
          stroke="var(--color-night)"
          strokeWidth={width * 1.1}
          pathLength={360}
          strokeDasharray={previewDashes(
            (1 - remaining) * 360,
            (remaining - Math.max(0, after)) * 360,
          )}
          transform="rotate(-90)"
        />
      )}
      {status !== 'late' && remaining > 0 && remaining < 1 && (
        <circle
          cx={radius * Math.cos(angle)}
          cy={radius * Math.sin(angle)}
          r={width * 1.15}
          fill={color}
        />
      )}
    </g>
  )
}
