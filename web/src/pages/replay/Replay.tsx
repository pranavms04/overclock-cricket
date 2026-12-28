import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SampleBadge } from '../../components/SampleBadge'
import { Scene, useReducedMotion, ViewButton } from '../../components/Scene'
import { StatusMark } from '../../components/StatusMark'
import type { Match } from '../../data/schemas'
import { formatClock } from '../../domain/clock'
import { ballsOf } from '../../domain/innings'
import { replayPoints } from '../../domain/replay'
import { rules } from '../../domain/rules'
import { percent, percentRange } from '../decide/format'
import { usePlayback } from '../decide/usePlayback'
import { OverChart } from './OverChart'
import { OverTable } from './OverTable'

const VIEWS = ['broadcast', 'tactical', 'captain'] as const
const button =
  'min-h-11 rounded-sm border border-line px-3.5 font-medium hover:border-floodlight disabled:cursor-not-allowed disabled:opacity-50'

const behindWords = (s: number) =>
  Math.round(s) === 0 ? 'On schedule' : `${formatClock(Math.abs(s))} ${s > 0 ? 'behind' : 'ahead'}`

/** The chosen innings and over live in the address, so any moment can be linked to. */
export function Replay({ match }: { match: Match }) {
  const [query, setQuery] = useSearchParams()
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const still = useReducedMotion()

  const innings = match.innings.find((i) => String(i.number) === query.get('innings'))
  const shown = innings ?? match.innings[0]
  if (!shown) throw new Error('a match has at least one innings')
  const points = useMemo(() => replayPoints(shown, rules), [shown])
  const asked = Number(query.get('over'))
  const selected = Number.isInteger(asked) && asked >= 1 && asked <= points.length ? asked : 1
  const point = points[selected - 1]
  if (!point) throw new Error('an innings has at least one over')

  const { over, clock } = point
  const bowler = shown.bowlers.find((b) => b.id === over.bowler_id)
  const balls = useMemo(() => over.balls ?? ballsOf(over, shown.number), [over, shown.number])
  const finish = useCallback(() => setPlaying(false), [])
  const kind = bowler?.type ?? 'pace'
  const playback = usePlayback(playing, kind, speed, finish, balls.length)

  const go = (number: number, to: number) => {
    setPlaying(false)
    setQuery({ innings: String(number), over: String(to) }, { replace: true })
  }
  const select = (to: number) => go(shown.number, to)

  const landed = playing ? playback.landed : balls.length
  const bowled = balls.slice(0, landed)
  const before = { runs: point.runs - over.runs, wickets: point.wickets - over.wickets }
  const score = `${before.runs + bowled.reduce((n, b) => n + b.runs, 0)}/${
    before.wickets + bowled.filter((b) => b.wicket).length
  }`
  const title = `Over ${selected}: ${bowler?.name ?? 'Unknown'}`

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-6 sm:px-8 lg:px-12">
      <title>{`${match.title} | OverClock`}</title>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-4xl sm:text-5xl">{match.title}</h1>
        <SampleBadge isSample={match.is_sample} />
      </div>
      <p className="mt-1 text-muted">{match.venue}</p>
      <div role="group" aria-label="Innings" className="mt-4 flex flex-wrap gap-1.5">
        {match.innings.map((i) => (
          <ViewButton key={i.number} on={i === shown} onClick={() => go(i.number, 1)}>
            {i.number === 1 ? 'First' : 'Second'} innings: {i.batting_team} bat
          </ViewButton>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="h-[38dvh] min-h-64 lg:h-[46dvh]">
          <Scene
            remaining={clock?.remaining ?? 1}
            status={clock?.status ?? 'safe'}
            penalised={clock?.penalised ?? false}
            initialCamera={playing ? 'broadcast' : 'tactical'}
            views={VIEWS}
            kind={kind}
            shot={(balls[playback.ball]?.runs ?? 0) >= 4 ? 'drive' : 'defend'}
            atRef={playback.timeRef}
            label={`The ground after over ${selected}. ${
              clock
                ? `${behindWords(clock.behind)}.${
                    clock.penalised ? ' Penalty: one fewer fielder may guard the boundary.' : ''
                  }`
                : 'The rope is full because nobody has timed this innings.'
            }`}
          />
        </div>
        <section aria-label="Selected over">
          <h2 className="text-3xl">{title}</h2>
          <p className="mt-1 text-muted">
            {bowler?.type === 'pace' ? 'Pace' : bowler?.type === 'spin' ? 'Spin' : 'Type not known'}
            , for {shown.bowling_team}
          </p>
          <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Balls in this over">
            {balls.map((ball, i) => (
              <li
                key={i}
                className={`clock flex size-10 items-center justify-center rounded-sm border text-xl font-semibold ${
                  i < landed ? 'border-floodlight' : 'border-line'
                } ${i < landed && ball.wicket ? 'bg-floodlight text-night' : ''}`}
              >
                {i < landed ? (
                  ball.wicket ? (
                    <abbr title="Wicket" className="no-underline">
                      W
                    </abbr>
                  ) : (
                    ball.runs
                  )
                ) : (
                  <span className="sr-only">Not bowled yet</span>
                )}
              </li>
            ))}
          </ol>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
            <Figure term="Score">{score}</Figure>
            <Figure term={`${shown.bowling_team} to win`}>
              {percent(over.win_probability.mid)}{' '}
              <span className="font-sans text-sm font-normal text-muted">
                {over.win_probability.low !== over.win_probability.high &&
                  percentRange(over.win_probability)}
              </span>
            </Figure>
            {clock && (
              <>
                <Figure term="Over took">{formatClock(clock.taken)}</Figure>
                <Figure term="Clock">
                  <span className="font-sans text-base">
                    <StatusMark status={clock.status} />
                  </span>
                </Figure>
              </>
            )}
          </dl>
          {!still && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              <button type="button" className={button} onClick={() => setPlaying(!playing)}>
                {playing ? 'Stop' : 'Play this over'}
              </button>
              {[1, 2].map((s) => (
                <ViewButton key={s} on={speed === s} onClick={() => setSpeed(s)}>
                  {s}x
                </ViewButton>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="sticky top-0 z-1 mt-5 flex items-center gap-3 border-y border-line bg-night py-2">
        <button
          type="button"
          className={button}
          disabled={selected === 1}
          onClick={() => select(selected - 1)}
        >
          Back
        </button>
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <span className="clock text-xl font-semibold whitespace-nowrap">Over {selected}</span>
          <input
            type="range"
            min={1}
            max={points.length}
            value={selected}
            aria-valuetext={`${title}, ${point.runs} for ${point.wickets}`}
            onChange={(e) => select(Number(e.target.value))}
            className="h-11 w-full min-w-0 accent-floodlight"
          />
        </label>
        <button
          type="button"
          className={button}
          disabled={selected === points.length}
          onClick={() => select(selected + 1)}
        >
          Next
        </button>
      </div>

      <div className="mt-5 space-y-6">
        {clock ? (
          <>
            <OverChart
              title="Time against schedule"
              hint="Above the line is behind"
              zero
              points={points.map((p) => ({ over: p.over.over, value: p.clock?.behind ?? 0 }))}
              selected={selected}
              onSelect={select}
              format={formatClock}
              describe={behindWords}
            />
            {points.some((p) => p.over.penalty_risk) && (
              <OverChart
                title="Penalty risk"
                hint="Chance the last over starts late"
                points={points.flatMap(({ over: o }) =>
                  o.penalty_risk
                    ? [
                        {
                          over: o.over,
                          value: o.penalty_risk.mid,
                          range: [o.penalty_risk.low, o.penalty_risk.high] as [number, number],
                        },
                      ]
                    : [],
                )}
                selected={selected}
                onSelect={select}
                format={percent}
                domain={[0, 1]}
                ticks={[0, 0.5, 1]}
              />
            )}
          </>
        ) : (
          <>
            <p className="max-w-prose border-l-2 border-floodlight pl-4">
              There is no clock for this innings, because nobody has timed it. Time against schedule
              and penalty risk will appear here once it has been recorded in the{' '}
              <Link to="/tagger" className="underline">
                tagger
              </Link>
              . The invented matches show all three charts.
            </p>
            <OverChart
              title="Runs in each over"
              hint="From the real scorecard"
              kind="bar"
              points={points.map((p) => ({ over: p.over.over, value: p.over.runs }))}
              selected={selected}
              onSelect={select}
              format={String}
              domain={[0, 30]}
              ticks={[0, 10, 20, 30]}
            />
          </>
        )}
        <OverChart
          title="Win chance"
          hint={`For ${shown.bowling_team}, who are bowling`}
          points={points.map(({ over: o }) => ({
            over: o.over,
            value: o.win_probability.mid,
            range: [o.win_probability.low, o.win_probability.high] as [number, number],
          }))}
          selected={selected}
          onSelect={select}
          format={percent}
          domain={[0, 1]}
          ticks={[0, 0.5, 1]}
        />
        <p className="max-w-prose text-sm text-muted">
          Click a chart, or use the slider, to move everything to that over.{' '}
          {match.is_sample
            ? 'Every number here is invented.'
            : 'Win chances come from models trained on earlier seasons only. They know the score, overs and wickets, but not who is batting. The band shows how far the answer moves when the past matches are redrawn.'}
        </p>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Every over</summary>
          <OverTable innings={shown} points={points} selected={selected} />
        </details>
      </div>
    </div>
  )
}

function Figure({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{term}</dt>
      <dd className="clock text-3xl leading-tight font-semibold">{children}</dd>
    </div>
  )
}
