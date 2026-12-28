import { Link } from 'react-router'
import { KindLegend } from '../components/charts/Marker'
import { Page } from '../components/Page'
import { QueryState } from '../components/QueryState'
import { useInsights, useSampleTimes } from '../data/queries'
import type { Insights as InsightsData, MeanRange } from '../data/schemas'
import { percent } from './decide/format'
import { ChartBlock } from './insights/ChartBlock'
import { OverTimes } from './insights/OverTimes'
import { RangeRows } from './insights/RangeRows'
import { TrendChart } from './insights/TrendChart'

const count = (n: number) => n.toLocaleString('en')
const one = (n: number) => n.toFixed(1)
const cells = (r: MeanRange | null) =>
  r ? [one(r.mean), `${one(r.low)} to ${one(r.high)}`, count(r.overs)] : ['Too few overs', '', '']

export default function Insights() {
  const { data, error, refetch } = useInsights()
  const sample = useSampleTimes(data !== undefined && data.times === null)
  return (
    <Page
      title="Insights"
      photo={{
        file: 'ground-night.webp',
        alt: 'Floodlights over a packed cricket ground under a purple evening sky.',
      }}
    >
      {data ? (
        <>
          <RealCharts data={data} />
          <section className="mt-20 border-t border-line pt-10">
            <h2 className="text-4xl">How long overs take</h2>
            {data.times ? (
              <div className="mt-8">
                <OverTimes times={data.times} isSample={false} />
              </div>
            ) : (
              <>
                <p className="mt-2 mb-10 max-w-prose text-lg">
                  Nobody publishes over times, and too few innings have been timed in the{' '}
                  <Link to="/tagger" className="underline">
                    tagger
                  </Link>{' '}
                  so far. Until then these four charts use invented numbers.
                </p>
                {sample.data ? (
                  <OverTimes times={sample.data.times} isSample={sample.data.is_sample} />
                ) : (
                  <QueryState
                    what="the example charts"
                    error={sample.error}
                    onRetry={() => void sample.refetch()}
                  />
                )}
              </>
            )}
          </section>
        </>
      ) : (
        <QueryState what="the charts" error={error} onRetry={() => void refetch()} />
      )}
    </Page>
  )
}

function RealCharts({ data }: { data: InsightsData }) {
  const years = `${data.first_season} to ${data.last_season}`
  const busiest = data.by_over.reduce((a, b) => (b.spin_share > a.spin_share ? b : a))
  const seasons = data.by_season
  const oldest = seasons[0]
  const newest = seasons.at(-1)
  const kindHead = ['Pace', '95% range', 'Overs', 'Spin', '95% range', 'Overs']
  return (
    <>
      <p className="mb-10 max-w-prose text-lg">
        The first four charts come from real IPL matches. Shaded areas and bars show the 95% range
        of each average: where two of them overlap a lot, the difference may be chance.
      </p>
      <ChartBlock
        title="Runs per over, by pace and spin"
        legend={<KindLegend />}
        sample={`${count(data.overs)} full overs in ${count(data.matches)} matches, ${years}. Points with fewer than 50 overs are left out.`}
        chart={
          <TrendChart
            label="Average runs in each over of the innings, for pace and for spin. The table below has every number."
            xName="Over"
            rows={data.by_over.map((o) => ({ x: o.over, pace: o.pace, spin: o.spin }))}
            ticks={[1, 5, 10, 15, 20]}
            yTicks={[6, 8, 10, 12, 14]}
            format={one}
          />
        }
        table={{
          head: ['Over', ...kindHead],
          rows: data.by_over.map((o) => [o.over, ...cells(o.pace), ...cells(o.spin)]),
        }}
      >
        Captains use spin where they expect it to work. So this shows what happened, not what would
        happen if they switched.
      </ChartBlock>
      <ChartBlock
        title="When captains use spin"
        sample={`${count(data.overs)} full overs in ${count(data.matches)} matches, ${years}.`}
        chart={
          <TrendChart
            label="Share of each over of the innings bowled by spinners. The table below has every number."
            xName="Over"
            rows={data.by_over.map((o) => ({ x: o.over, share: o.spin_share }))}
            ticks={[1, 5, 10, 15, 20]}
            yTicks={[0, 0.25, 0.5, 0.75, 1]}
            format={percent}
          />
        }
        table={{
          head: ['Over', 'Bowled by spin'],
          rows: data.by_over.map((o) => [o.over, percent(o.spin_share)]),
        }}
      >
        Spin peaks in over {busiest.over}, at {percent(busiest.spin_share)} of overs. By the 20th it
        is {percent(data.by_over.at(-1)?.spin_share ?? 0)}.
      </ChartBlock>
      <ChartBlock
        title="Runs per over as dew rises"
        legend={<KindLegend />}
        sample={`${count(data.by_dew.reduce((n, d) => n + d.pace.overs + d.spin.overs, 0))} full overs in ${count(data.night_matches)} night matches, ${years}. Dew is estimated from weather records, not measured.`}
        chart={
          <RangeRows
            domain={[6, 12]}
            format={one}
            rows={data.by_dew.flatMap((d) =>
              (['pace', 'spin'] as const).map((kind) => ({
                label: `${d.label}, ${kind}`,
                kind,
                ...d[kind],
              })),
            )}
          />
        }
        table={{
          head: ['Dew', ...kindHead],
          rows: data.by_dew.map((d) => [d.label, ...cells(d.pace), ...cells(d.spin)]),
        }}
      >
        If dew hurt spin, spin’s runs would climb from dry to heavy while pace stayed level. The{' '}
        <Link to="/method#dew" className="underline">
          Method page
        </Link>{' '}
        has a fairer test, which compares overs in the same innings.
      </ChartBlock>
      {oldest && newest && (
        <ChartBlock
          title="Runs per over, season by season"
          sample={`${count(seasons.reduce((n, s) => n + s.runs.overs, 0))} full overs, ${oldest.season} to ${newest.season}. Rain-shortened matches are left out.`}
          chart={
            <TrendChart
              label="Average runs per over in each IPL season. The table below has every number."
              xName="Season"
              rows={seasons.map((s) => ({ x: s.season, all: s.runs }))}
              ticks={[2010, 2014, 2018, 2022, 2026]}
              yTicks={[6, 7, 8, 9, 10, 11]}
              format={one}
            />
          }
          table={{
            head: ['Season', 'Runs per over', '95% range', 'Overs'],
            rows: seasons.map((s) => [s.season, ...cells(s.runs)]),
          }}
        >
          A full over cost {one(oldest.runs.mean)} runs in {oldest.season} and{' '}
          {one(newest.runs.mean)} in {newest.season}. That is why the models judge a score against
          recent scoring, not against every season since {oldest.season}.
        </ChartBlock>
      )}
    </>
  )
}
