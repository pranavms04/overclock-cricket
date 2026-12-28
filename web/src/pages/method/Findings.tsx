import type { ReactNode } from 'react'
import { QueryState } from '../../components/QueryState'
import { useResults } from '../../data/queries'
import type { Results } from '../../data/schemas'
import { percent } from '../decide/format'

const count = (n: number) => n.toLocaleString('en')

const QUESTIONS = [
  { id: 'runs', label: 'Runs in an over' },
  { id: 'wickets', label: 'Wickets in an over' },
  { id: 'first_innings', label: 'Who wins, judged during the first innings' },
  { id: 'chase', label: 'Who wins a chase' },
] as const

const MODEL: Record<Results['scores'][number]['model'], string> = {
  simple_average: 'All-time average',
  recent_average: 'Average of the last 100 matches',
  linear: 'Linear model',
  logistic: 'Logistic model',
  lightgbm: 'LightGBM',
}

const signed = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(n)}`

const change = (n: number) => `${Math.abs(n)} ${n < 0 ? 'fewer' : 'more'}`

/** Every number here is read from results.json, which the ml pipeline writes. */
export function Findings() {
  const { data, error, refetch } = useResults()
  if (!data)
    return (
      <section>
        <h2>Test results</h2>
        <QueryState what="the test results" error={error} onRetry={() => void refetch()} />
      </section>
    )
  const { simulator, dew, over_times: times } = data
  return (
    <>
      <section>
        <h2>Test results</h2>
        <p>
          Data: {count(data.matches)} IPL matches and {count(data.overs)} overs, from{' '}
          {data.first_date} to {data.last_date}. Each model was tested on seasons it had not seen,
          from {data.first_test_season} on, learning only from earlier ones.
        </p>
        <Scores scores={data.scores.filter((s) => s.split === 'season')} />
        <p className="mt-3">
          LightGBM predicts runs a little better than an average. Wickets are close to luck. For
          chases, the simpler logistic model did best. During the first innings the winner is much
          harder to call, because nobody knows yet what a good score is.
        </p>
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">
            The same test on random matches from every season
          </summary>
          <Scores scores={data.scores.filter((s) => s.split === 'match')} />
        </details>
      </section>
      <section>
        <h2>Can the win chances be trusted?</h2>
        <p>
          The simulator was given {count(simulator.matches)} real chases with eight overs left. The
          clock was switched off, because their over times are unknown. Its squared error was{' '}
          {simulator.error.toFixed(3)}, against {simulator.baseline_error.toFixed(3)} for always
          guessing the average. If it were perfect, the two columns below would match.
        </p>
        <Table head={['It said', 'Bowling side won', 'Chases']}>
          {simulator.calibration.map((b) => (
            <tr key={b.predicted} className="border-b border-line">
              <th scope="row" className="py-1.5 font-semibold">
                {percent(b.predicted)}
              </th>
              <td className="py-1.5">{percent(b.actual)}</td>
              <td className="py-1.5">{b.count}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section id="dew">
        <h2>Does dew really hurt spin?</h2>
        <p>
          {dew.runs.low > 0
            ? 'Yes, in this data.'
            : dew.runs.high < 0
              ? 'Not in this data. It points the other way.'
              : 'We found no clear sign of it.'}{' '}
          Compared with pace in the same innings, and allowing for grounds that suit spin, an over
          of spin in full dew went for {Math.abs(dew.runs.mid)} runs{' '}
          {dew.runs.mid < 0 ? 'fewer' : 'more'} than in dry air. The plausible range runs from{' '}
          {change(dew.runs.low)} to {change(dew.runs.high)}, based on {count(dew.overs)} overs in{' '}
          {count(dew.matches)} night matches.
        </p>
        <p className="mt-3">
          This does not prove dew is harmless. The estimate is rough, and captains may already avoid
          spin when the ball is wet. For the real situation, dew is given no cost.
        </p>
      </section>
      <section>
        <h2>How long does an over take?</h2>
        <p>
          {times.model && times.error_seconds !== null && times.baseline_error_seconds !== null
            ? `From ${times.innings} timed innings, predictions miss by ${times.error_seconds} seconds on average, against ${times.baseline_error_seconds} for a simple average.`
            : `Not known yet. ${times.innings} of the ${times.innings_needed} innings needed have been timed. The model is built and tested on made-up times, and will not report anything until then.`}
        </p>
      </section>
    </>
  )
}

function Table({ head, children }: { head: readonly string[]; children: ReactNode }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-base">
        <thead className="text-muted">
          <tr className="border-b border-line">
            {head.map((h) => (
              <th key={h} scope="col" className="py-1.5 pr-3 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Scores({ scores }: { scores: Results['scores'] }) {
  return (
    <Table head={['Model', 'Error cut by', 'Plausible range']}>
      {QUESTIONS.map(({ id, label }) => {
        const rows = scores.filter((s) => s.question === id)
        return [
          <tr key={id} className="border-b border-line">
            <th scope="colgroup" colSpan={3} className="pt-4 pb-1.5 font-semibold">
              {label}
              <span className="font-normal text-muted">
                {' '}
                ({count(rows[0]?.rows ?? 0)} tests in {count(rows[0]?.matches ?? 0)} matches)
              </span>
            </th>
          </tr>,
          ...rows.map((s) => (
            <tr key={`${id}-${s.model}`} className="border-b border-line">
              <th scope="row" className="py-1.5 pr-3 font-normal">
                {MODEL[s.model]}
              </th>
              {s.gain ? (
                <>
                  <td className="py-1.5 pr-3 font-semibold">{signed(s.gain.mid)}%</td>
                  <td className="py-1.5">
                    {signed(s.gain.low)} to {signed(s.gain.high)}%
                  </td>
                </>
              ) : (
                <td colSpan={2} className="py-1.5 text-muted">
                  Baseline
                </td>
              )}
            </tr>
          )),
        ]
      })}
    </Table>
  )
}
