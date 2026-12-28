import { KIND } from './style'

interface MarkerProps {
  kind: keyof typeof KIND
  cx?: number
  cy?: number
}

/** A chart point. Pace is round and spin is square, so colour is never the only difference. */
export function Marker({ kind, cx = 6, cy = 6 }: MarkerProps) {
  const { color, shape } = KIND[kind]
  const paint = { fill: color, stroke: 'var(--color-night)', strokeWidth: 2 }
  return shape === 'circle' ? (
    <circle cx={cx} cy={cy} r={5} {...paint} />
  ) : (
    <rect x={cx - 5} y={cy - 5} width={10} height={10} {...paint} />
  )
}

export function KindLegend() {
  return (
    <ul className="flex gap-5 text-sm" aria-label="Key">
      {(['pace', 'spin'] as const).map((kind) => (
        <li key={kind} className="flex items-center gap-1.5">
          <svg width={12} height={12} aria-hidden="true">
            <Marker kind={kind} />
          </svg>
          {KIND[kind].label}
        </li>
      ))}
    </ul>
  )
}
