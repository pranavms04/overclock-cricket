import type { ReactNode } from 'react'
import type { ClockStatus } from '../domain/clock'
import { RingArc } from './RingArc'

interface Ground2DProps {
  remaining: number
  after?: number
  status: ClockStatus
  /** Moves one boundary fielder inside the circle and marks the gap. */
  penalised: boolean
  label: string
  className?: string
  /** Extra marks, drawn in metres from the middle of the pitch. */
  children?: ReactNode
}

/** Metres from the middle of the pitch, bowler at the bottom. */
const BOUNDARY = 70
const DEEP: readonly [number, number][] = [
  [-59, -14],
  [-31, 52],
  [30, 53],
  [40, -45],
]
const INSIDE: readonly [number, number][] = [
  [-15, -24],
  [-22, 3],
  [-11, 24],
  [18, -16],
]
const FIFTH_DEEP: readonly [number, number] = [59, 14]
const FIFTH_INSIDE: readonly [number, number] = [21, 9]

/** Top-down plan of the ground. The readable 2D twin of every 3D scene. */
export function Ground2D({
  remaining,
  after,
  status,
  penalised,
  label,
  className,
  children,
}: Ground2DProps) {
  const [fx, fy] = penalised ? FIFTH_INSIDE : FIFTH_DEEP
  return (
    <svg viewBox="-80 -80 160 160" role="img" aria-label={label} className={className}>
      <circle r={BOUNDARY} fill="var(--color-turf)" />
      {/* Mowing bands: the same turf, slightly shaded. */}
      <g stroke="var(--color-night)" strokeOpacity={0.09} strokeWidth={8} fill="none">
        {[12, 28, 44, 60].map((r) => (
          <circle key={r} r={r} />
        ))}
      </g>
      {/* 30-yard circle: two half circles around the stumps, joined by straight lines. */}
      <rect
        x={-27.4}
        y={-37.5}
        width={54.8}
        height={75}
        rx={27.4}
        fill="none"
        stroke="var(--color-floodlight)"
        strokeOpacity={0.55}
        strokeWidth={0.6}
        strokeDasharray="2.4 2"
      />
      <rect x={-1.6} y={-11} width={3.2} height={22} fill="#cdbf98" />
      <g stroke="var(--color-night)" strokeWidth={0.5}>
        <path d="M-1.6-10h3.2M-1.6 10h3.2" />
      </g>
      <g fill="var(--color-floodlight)">
        {[...DEEP, ...INSIDE].map(([x, y]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r={2} />
        ))}
        {/* Wicketkeeper and bowler. */}
        <circle cx={0} cy={-19} r={2} />
        <circle cx={3.5} cy={15} r={2} />
      </g>
      <g fill="var(--color-night)" stroke="var(--color-floodlight)" strokeWidth={0.7}>
        <circle cx={-2} cy={-8.5} r={1.7} />
        <circle cx={3.6} cy={8.5} r={1.7} />
      </g>
      {penalised && (
        <g>
          {/* Wedge from the striker to the rope, centred on the empty position. */}
          <path
            d="M-2 -8.5 L68.3 5.2 A68.5 68.5 0 0 1 62.8 27.4 Z"
            fill="var(--color-leather)"
            fillOpacity={0.6}
          />
          <circle
            cx={FIFTH_DEEP[0]}
            cy={FIFTH_DEEP[1]}
            r={3.2}
            fill="none"
            stroke="var(--color-floodlight)"
            strokeWidth={0.8}
            strokeDasharray="1.6 1.3"
          />
          <text
            x={41}
            y={26}
            textAnchor="middle"
            fill="var(--color-floodlight)"
            fontFamily="var(--font-display)"
            fontWeight={600}
            fontSize={6.5}
          >
            Gap
          </text>
        </g>
      )}
      <circle
        className="fielder"
        r={2.3}
        fill="var(--color-floodlight)"
        style={{ transform: `translate(${fx}px, ${fy}px)` }}
      />
      {children}
      <RingArc radius={BOUNDARY} width={3} remaining={remaining} after={after} status={status} />
    </svg>
  )
}
