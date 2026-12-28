import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AXIS, GRID, LINE } from '../../components/charts/style'

const OVERS = 20
/** Space either side of the plot, the same on every chart so that they line up. */
const LEFT = 52
const RIGHT = 8

export interface ChartPoint {
  over: number
  value: number
  range?: [number, number]
}

interface OverChartProps {
  title: string
  /** What up and down mean, in a few words. */
  hint: string
  points: readonly ChartPoint[]
  selected: number
  onSelect: (over: number) => void
  format: (value: number) => string
  /** Words for the reading, when the axis format is too terse. */
  describe?: (value: number) => string
  kind?: 'line' | 'bar'
  domain?: [number, number]
  ticks?: number[]
  /** Draws a rule at zero, the schedule itself. */
  zero?: boolean
}

/** One of the replay's aligned charts. All share the same over axis, so they line up. */
export function OverChart({
  title,
  hint,
  points,
  selected,
  onSelect,
  format,
  describe = format,
  kind = 'line',
  domain,
  ticks,
  zero,
}: OverChartProps) {
  const now = points.find((p) => p.over === selected)
  const reading = now
    ? `${describe(now.value)}${
        now.range && now.range[0] !== now.range[1]
          ? ` (${format(now.range[0])} to ${format(now.range[1])})`
          : ''
      }`
    : ''
  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          <span className="font-semibold">{title}</span>{' '}
          <span className="text-sm text-muted">{hint}</span>
        </span>
        <span className="clock text-xl font-semibold">{reading}</span>
      </figcaption>
      <div
        role="img"
        aria-label={`${title}. After over ${selected}: ${reading}. The table below lists every over.`}
        className="mt-1 h-36 cursor-pointer"
        onClick={(e) => {
          // Worked out from the position, because the chart may not have caught up with a tap.
          const box = e.currentTarget.getBoundingClientRect()
          const across = (e.clientX - box.left - LEFT) / (box.width - LEFT - RIGHT)
          const over = Math.min(OVERS, Math.max(1, Math.ceil(across * OVERS)))
          if (points.some((p) => p.over === over)) onSelect(over)
        }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={[...points]}
            margin={{ top: 8, right: RIGHT, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid {...GRID} vertical={false} />
            <XAxis
              {...AXIS}
              dataKey="over"
              type="number"
              domain={[0.5, OVERS + 0.5]}
              ticks={[1, 5, 10, 15, 20]}
            />
            <YAxis
              {...AXIS}
              axisLine={false}
              width={LEFT}
              domain={domain ?? ['auto', 'auto']}
              ticks={ticks}
              tickFormatter={format}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: 'var(--color-muted)', fill: 'var(--color-stand)' }}
              content={({ active, payload }) => {
                const point = payload[0]?.payload as ChartPoint | undefined
                return active && point ? (
                  <div className="rounded-sm border border-line bg-night px-2.5 py-1.5 text-sm">
                    <span className="text-muted">Over {point.over}</span>{' '}
                    <strong>{describe(point.value)}</strong>
                  </div>
                ) : null
              }}
            />
            {zero && <ReferenceLine y={0} stroke="var(--color-muted)" />}
            <ReferenceLine x={selected} stroke={LINE} strokeWidth={1.5} />
            {kind === 'line' && points.some((p) => p.range) && (
              <Area
                dataKey="range"
                stroke="none"
                fill={LINE}
                fillOpacity={0.18}
                isAnimationActive={false}
                activeDot={false}
              />
            )}
            {kind === 'line' ? (
              <Line
                dataKey="value"
                stroke={LINE}
                strokeWidth={2}
                isAnimationActive={false}
                activeDot={false}
                dot={({ cx, cy, payload }: { cx?: number; cy?: number; payload?: ChartPoint }) =>
                  payload?.over === selected ? (
                    <circle
                      key="selected"
                      cx={cx}
                      cy={cy}
                      r={5}
                      fill={LINE}
                      stroke="var(--color-night)"
                      strokeWidth={2}
                    />
                  ) : (
                    <g key={payload?.over} />
                  )
                }
              />
            ) : (
              <Bar
                dataKey="value"
                fill={LINE}
                fillOpacity={0.75}
                barSize={12}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}
