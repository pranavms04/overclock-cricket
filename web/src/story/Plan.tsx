import { Ground2D } from '../components/Ground2D'
import { seeded } from '../domain/random'
import { ACTIONS } from '../three/pose'
import type { StoryView } from './direct'

/** 2D drawing of each scene, for browsers without WebGL and anyone who prefers it. */
export function Plan({ view, label }: { view: StoryView; label: string }) {
  if (view.split) return <RunUps label={label} />
  if (view.camera === 'turn') return <Turn wet={view.dew > 0.5} label={label} />
  return (
    <div className="absolute inset-0 flex items-center justify-center p-4">
      <Ground2D
        className="h-full max-h-full w-full"
        label={label}
        remaining={view.remaining}
        status={view.status}
        penalised={view.penalised}
      >
        {view.paths === 'fan' && (
          <g stroke="var(--color-floodlight)" strokeWidth={0.3} strokeOpacity={0.6}>
            {FAN.map(([x, y], i) => (
              <line key={i} x1={-2} y1={-8.5} x2={x} y2={y} />
            ))}
            <line x1={-2} y1={-8.5} x2={25} y2={-3} strokeWidth={1.4} strokeOpacity={1} />
          </g>
        )}
        {view.scene === 2 && view.penalised && (
          <line
            x1={-2}
            y1={-8.5}
            x2={64}
            y2={17}
            stroke="var(--color-floodlight)"
            strokeWidth={1}
            strokeDasharray="3 2"
          />
        )}
      </Ground2D>
    </div>
  )
}

const FAN = (() => {
  const random = seeded(6)
  return Array.from({ length: 90 }, () => {
    const angle = random() * Math.PI * 2
    const reach = 12 + 54 * Math.sqrt(random())
    return [Math.cos(angle) * reach, Math.sin(angle) * reach] as const
  })
})()

const text = {
  fill: 'var(--color-floodlight)',
  fontFamily: 'var(--font-display)',
  fontWeight: 600,
} as const

/** The two run-ups to scale, side by side. The page adds names and stopwatches above. */
function RunUps({ label }: { label: string }) {
  return (
    <svg
      viewBox="0 0 100 80"
      role="img"
      aria-label={label}
      className="absolute inset-0 size-full p-4"
    >
      {(['pace', 'spin'] as const).map((kind, i) => {
        const x = i === 0 ? 27 : 73
        const length = (ACTIONS[kind].markZ - ACTIONS[kind].creaseZ) * 2.3
        return (
          <g key={kind}>
            <path
              d={`M${x} ${27 + length}V27`}
              stroke="var(--color-floodlight)"
              strokeWidth={1.6}
              strokeDasharray="2 1.6"
            />
            <path d={`M${x - 8} 25.5h16`} stroke="var(--color-floodlight)" strokeWidth={0.8} />
            <circle cx={x} cy={27 + length} r={2.2} fill="var(--color-floodlight)" />
          </g>
        )
      })}
      <path d="M50 4V76" stroke="var(--color-line)" strokeWidth={0.5} />
    </svg>
  )
}

/** The pitch from above: a dry ball turns more than a wet one. Turn is exaggerated. */
function Turn({ wet, label }: { wet: boolean; label: string }) {
  return (
    <svg
      viewBox="0 0 100 80"
      role="img"
      aria-label={label}
      className="absolute inset-0 size-full p-4"
    >
      <rect x={32} y={4} width={36} height={72} fill="#cdbf98" />
      <g stroke="var(--color-night)" fill="none" strokeWidth={0.9}>
        <path d="M34 14h32M34 66h32" strokeWidth={0.5} />
        <path d="M55 66 L42 34 L50 14" strokeDasharray="2.4 1.8" />
        {wet && <path d="M55 66 L49 34 L50 14" strokeWidth={1.5} />}
      </g>
      <text x={28} y={36} textAnchor="end" fontSize={5} {...text}>
        Dry ball
      </text>
      {wet && (
        <text x={72} y={36} fontSize={5} {...text}>
          Wet ball
        </text>
      )}
    </svg>
  )
}
