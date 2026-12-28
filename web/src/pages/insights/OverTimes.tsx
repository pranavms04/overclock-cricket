import { KindLegend } from '../../components/charts/Marker'
import { SampleBadge } from '../../components/SampleBadge'
import type { MeanRange, TimeGroups } from '../../data/schemas'
import { formatClock } from '../../domain/clock'
import { ChartBlock } from './ChartBlock'
import { RangeRows, type RangeRow } from './RangeRows'

const GROUPS = [
  { key: 'type', title: 'Seconds per over: pace or spin' },
  { key: 'phase', title: 'Seconds per over: stage of the innings' },
  { key: 'wickets', title: 'Seconds per over: with and without a wicket' },
  { key: 'reviews', title: 'Seconds per over: with and without a review' },
] as const

interface OverTimesProps {
  times: TimeGroups
  isSample: boolean
}

export function OverTimes({ times, isSample }: OverTimesProps) {
  const all = GROUPS.flatMap(({ key }) => times[key])
  // One scale for all four charts, so their bars can be compared.
  const domain = [
    Math.floor(Math.min(...all.map((g) => g.low)) / 30) * 30,
    Math.ceil(Math.max(...all.map((g) => g.high)) / 30) * 30,
  ] as const
  return (
    <>
      {GROUPS.map(({ key, title }) => (
        <ChartBlock
          key={key}
          title={title}
          badge={<SampleBadge isSample={isSample} />}
          legend={key === 'type' ? <KindLegend /> : undefined}
          sample={`${isSample ? 'Invented: ' : ''}${times.overs.toLocaleString('en')} overs in ${times.innings} innings, without time-outs. ${times[
            key
          ]
            .map((g) => `${g.label}: ${g.overs}`)
            .join('. ')}. The bar holds the middle 80% of overs.`}
          chart={
            <RangeRows
              domain={domain}
              format={formatClock}
              rows={times[key].map((g: MeanRange & { label: string }): RangeRow => ({
                ...g,
                kind: g.label === 'Spin' ? 'spin' : 'pace',
              }))}
            />
          }
          table={{
            head: ['Group', 'Average', 'Middle 80%', 'Overs'],
            rows: times[key].map((g) => [
              g.label,
              formatClock(g.mean),
              `${formatClock(g.low)} to ${formatClock(g.high)}`,
              g.overs,
            ]),
          }}
        >
          {isSample
            ? 'An example of what this chart will show. These numbers were made up.'
            : 'From innings timed by hand.'}
        </ChartBlock>
      ))}
    </>
  )
}
