import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Marker } from '../../components/charts/Marker'
import { AXIS, GRID, KIND, LINE } from '../../components/charts/style'
import type { MeanRange } from '../../data/schemas'

type Kind = keyof typeof KIND
export interface TrendRow {
  x: number
  pace?: MeanRange | null
  spin?: MeanRange | null
  /** A single unnamed series. */
  all?: MeanRange
  share?: number
}

interface TrendChartProps {
  label: string
  xName: string
  rows: readonly TrendRow[]
  ticks: number[]
  yTicks: number[]
  format: (value: number) => string
}

const range = (r: MeanRange | null | undefined) => (r ? [r.low, r.high] : null)

export function TrendChart({ label, xName, rows, ticks, yTicks, format }: TrendChartProps) {
  const kinds = (['pace', 'spin'] as const).filter((k) => rows.some((r) => r[k]))
  const first = rows[0]?.x ?? 0
  const last = rows.at(-1)?.x ?? 1
  const lines: { key: Kind | 'all'; color: string }[] = [
    ...kinds.map((key) => ({ key, color: KIND[key].color })),
    ...(rows.some((r) => r.all) ? [{ key: 'all' as const, color: LINE }] : []),
  ]
  const describe = (row: TrendRow) =>
    [
      row.pace && `Pace ${format(row.pace.mean)}, ${row.pace.overs} overs`,
      row.spin && `Spin ${format(row.spin.mean)}, ${row.spin.overs} overs`,
      row.all && `${format(row.all.mean)}, ${row.all.overs.toLocaleString('en')} overs`,
      row.share !== undefined && format(row.share),
    ].filter((t) => typeof t === 'string')

  return (
    <div role="img" aria-label={label} className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={[...rows]}
          margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
          accessibilityLayer={false}
        >
          <CartesianGrid {...GRID} vertical={false} />
          <XAxis
            {...AXIS}
            dataKey="x"
            type="number"
            domain={[first - 0.6, last + 0.6]}
            ticks={ticks}
          />
          <YAxis
            {...AXIS}
            axisLine={false}
            width={44}
            domain={[yTicks[0] ?? 0, yTicks.at(-1) ?? 1]}
            ticks={yTicks}
            tickFormatter={format}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'var(--color-muted)', fill: 'var(--color-stand)' }}
            content={({ active, payload }) => {
              const row = payload[0]?.payload as TrendRow | undefined
              return active && row ? (
                <div className="rounded-sm border border-line bg-night px-3 py-2 text-sm">
                  <p className="text-muted">
                    {xName} {row.x}
                  </p>
                  {describe(row).map((t) => (
                    <p key={t}>{t}</p>
                  ))}
                </div>
              ) : null
            }}
          />
          {lines.map(({ key, color }) => (
            <Area
              key={`${key}-range`}
              dataKey={(row: TrendRow) => range(row[key])}
              stroke="none"
              fill={color}
              fillOpacity={0.16}
              isAnimationActive={false}
              activeDot={false}
            />
          ))}
          {lines.map(({ key, color }) => (
            <Line
              key={key}
              dataKey={(row: TrendRow) => row[key]?.mean ?? null}
              stroke={color}
              strokeWidth={2}
              isAnimationActive={false}
              activeDot={false}
              dot={({ cx, cy, payload }: { cx?: number; cy?: number; payload?: TrendRow }) =>
                payload?.[key] ? (
                  <Marker
                    key={`${key}-${payload.x}`}
                    kind={key === 'spin' ? 'spin' : 'pace'}
                    cx={cx}
                    cy={cy}
                  />
                ) : (
                  <g key={`${key}-${payload?.x ?? 0}`} />
                )
              }
            />
          ))}
          {rows.some((r) => r.share !== undefined) && (
            <Bar
              dataKey="share"
              fill={KIND.spin.color}
              maxBarSize={20}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
