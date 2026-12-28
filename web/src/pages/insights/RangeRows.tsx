import { Marker } from '../../components/charts/Marker'

export interface RangeRow {
  label: string
  kind?: 'pace' | 'spin'
  mean: number
  low: number
  high: number
}

interface RangeRowsProps {
  rows: readonly RangeRow[]
  domain: readonly [number, number]
  format: (value: number) => string
}

/** One line per group: a bar from low to high, with the average marked and written out. */
export function RangeRows({ rows, domain: [from, to], format }: RangeRowsProps) {
  const at = (v: number) => `${((v - from) / (to - from)) * 100}%`
  return (
    <ul className="space-y-1.5">
      {rows.map((r, i) => (
        <li
          key={i}
          title={`${r.label}: ${format(r.mean)} (${format(r.low)} to ${format(r.high)})`}
          className="grid min-h-8 grid-cols-[7.5rem_1fr_3.5rem] items-center gap-3 hover:bg-stand"
        >
          <span className="text-sm">{r.label}</span>
          <span className="relative h-5 border-l border-line" aria-hidden="true">
            <span
              className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-40 ${
                r.kind === 'spin' ? 'bg-spin' : 'bg-floodlight'
              }`}
              style={{ left: at(r.low), right: `calc(100% - ${at(r.high)})` }}
            />
            <svg
              width={12}
              height={12}
              className="absolute top-1/2 -translate-1/2"
              style={{ left: at(r.mean) }}
            >
              <Marker kind={r.kind ?? 'pace'} />
            </svg>
          </span>
          <span className="clock text-xl font-semibold">{format(r.mean)}</span>
        </li>
      ))}
      <li
        className="grid grid-cols-[7.5rem_1fr_3.5rem] gap-3 text-sm text-muted"
        aria-hidden="true"
      >
        <span />
        <span className="flex justify-between border-t border-line pt-1">
          <span>{format(from)}</span>
          <span>{format((from + to) / 2)}</span>
          <span>{format(to)}</span>
        </span>
      </li>
    </ul>
  )
}
