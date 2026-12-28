import type { Eligibility } from '../../domain/eligibility'
import { INELIGIBLE_TEXT } from '../../domain/eligibility'
import type { Option } from '../../domain/forecast'
import type { ScenarioBowler } from '../../domain/innings'
import { clockRange, percent, percentRange, runsRange } from './format'

const oversText = (n: number) => `${n} ${n === 1 ? 'over' : 'overs'} left`

interface BowlerCardProps {
  bowler: ScenarioBowler
  eligibility: Eligibility
  option: Option | undefined
  isPick: boolean
  onPreview: (id: string | null) => void
  onChoose: (id: string) => void
}

/** One option for the next over. Pointing at it or focusing it previews the effect. */
export function BowlerCard({
  bowler,
  eligibility,
  option,
  isPick,
  onPreview,
  onChoose,
}: BowlerCardProps) {
  if (!option)
    return (
      <li className="flex items-baseline justify-between gap-3 border-t border-line px-3 py-2.5 text-muted">
        <span>
          {bowler.name}, {bowler.type}
        </span>
        <span className="text-right text-sm">
          {eligibility.reason ? INELIGIBLE_TEXT[eligibility.reason] : 'Not available'}
        </span>
      </li>
    )
  const win = option.winProbability
  return (
    <li
      onPointerEnter={(e) => e.pointerType === 'mouse' && onPreview(bowler.id)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onPreview(null)}
      className="relative rounded-sm border border-line bg-stand px-3 py-3 hover:border-floodlight has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-floodlight"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => onChoose(bowler.id)}
            onFocus={() => onPreview(bowler.id)}
            onBlur={() => onPreview(null)}
            className="cursor-pointer text-left text-lg leading-tight font-semibold outline-none after:absolute after:inset-0"
          >
            <span className="sr-only">Bowl </span>
            {bowler.name}
          </button>
          <p className="text-sm text-muted">
            {bowler.type === 'pace' ? 'Pace' : 'Spin'}, {oversText(eligibility.oversLeft)}
          </p>
          {isPick && <p className="mt-1 text-sm font-semibold">Model’s pick</p>}
        </div>
        <div className="w-32 text-right">
          <p className="clock text-3xl leading-none font-semibold">
            {percent(win.mid)} <span className="font-sans text-sm font-normal">win</span>
          </p>
          <div className="relative mt-1.5 h-1 bg-line" aria-hidden="true">
            <span
              className="absolute inset-y-0 bg-floodlight"
              style={{ left: percent(win.low), right: percent(1 - win.high) }}
            />
          </div>
          <p className="mt-1 text-sm text-muted">{percentRange(win)}</p>
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-3 gap-2">
        {[
          ['Over takes', clockRange(option.seconds)],
          ['Runs', runsRange(option.runs)],
          ['Penalty risk', percentRange(option.penaltyRisk)],
        ].map(([term, value]) => (
          <div key={term}>
            <dt className="text-sm text-muted">{term}</dt>
            <dd className="clock text-lg leading-tight font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  )
}
