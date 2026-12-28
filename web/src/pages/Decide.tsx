import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Page } from '../components/Page'
import { QueryState } from '../components/QueryState'
import { SampleBadge } from '../components/SampleBadge'
import { Scene, useReducedMotion } from '../components/Scene'
import { StatusMark } from '../components/StatusMark'
import { useManifest, useScenario } from '../data/queries'
import type { Manifest, Scenario } from '../data/schemas'
import { formatClock, ringRemaining, type ClockStatus } from '../domain/clock'
import { forecast, reasonFor, TOO_CLOSE, TRIALS } from '../domain/forecast'
import {
  allowanceOf,
  ballsOf,
  dewAfter,
  eligibilityNow,
  finalOverPenalised,
  openingState,
  playInnings,
  resultOf,
} from '../domain/innings'
import { rules } from '../domain/rules'
import { decodeGame, MAX_EXTRA_SECONDS, MAX_SEED, type Game } from '../domain/shareLink'
import { BowlerCard } from './decide/BowlerCard'
import { actionClass, EndScreen } from './decide/EndScreen'
import { percent, percentRange } from './decide/format'
import { OverInPlay } from './decide/OverInPlay'
import { usePlayback } from './decide/usePlayback'

/** Display choice: from this penalty risk the ring turns amber. */
const TIGHT_RISK = 0.25

/** The whole rope has to be in view here, because choices are previewed on it. */
const VIEWS = ['tactical', 'broadcast', 'captain'] as const

const newSeed = () => Math.floor(Math.random() * MAX_SEED)

export default function Decide() {
  const manifest = useManifest()
  if (!manifest.data)
    return (
      <Page title="Captain’s decision">
        <QueryState
          what="the match situations"
          error={manifest.error}
          onRetry={() => void manifest.refetch()}
        />
      </Page>
    )
  return <Situation choices={manifest.data.scenarios} />
}

function Situation({ choices }: { choices: Manifest['scenarios'] }) {
  const [query, setQuery] = useSearchParams()
  // An unknown name in a link falls back to the first situation, which is a real one.
  const id = (choices.find((s) => s.id === query.get('m')) ?? choices[0])?.id ?? ''
  const { data, error, refetch } = useScenario(id)
  if (!data)
    return (
      <Page title="Captain’s decision">
        <QueryState what="the match situation" error={error} onRetry={() => void refetch()} />
      </Page>
    )
  return (
    <Captaincy
      key={id}
      scenario={data}
      picker={
        <label className="mt-1 flex min-w-0 items-center gap-x-2 text-sm">
          <span className="text-muted">Situation</span>
          <select
            value={id}
            onChange={(e) => setQuery({ m: e.target.value })}
            className="min-h-11 w-full min-w-0 rounded-sm border border-line bg-night px-2"
          >
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id.startsWith('sample') ? `Invented: ${s.title}` : `Real: ${s.title}`}
              </option>
            ))}
          </select>
        </label>
      }
    />
  )
}

function Captaincy({ scenario, picker }: { scenario: Scenario; picker: ReactNode }) {
  const [query] = useSearchParams()
  const [shared] = useState(() => decodeGame(query, scenario, rules))
  const [game, setGame] = useState<Game>(
    () => shared ?? { seed: newSeed(), extraSeconds: 0, picks: [] },
  )
  const [dew, setDew] = useState(() => dewFor(scenario, game))
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const reducedMotion = useReducedMotion()
  const heading = useRef<HTMLHeadingElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const { seed, extraSeconds, picks } = game
  const played = useMemo(
    () => playInnings(scenario, picks, extraSeconds, seed, rules),
    [scenario, picks, extraSeconds, seed],
  )
  const last = played[played.length - 1]
  const state = useMemo(() => last?.after ?? openingState(scenario), [scenario, last])
  const result = resultOf(scenario, state)
  const options = useMemo(
    () => forecast(scenario, state, dew, extraSeconds, rules),
    [scenario, state, dew, extraSeconds],
  )
  const [best, second] = options
  const level = best && second && best.winProbability.mid - second.winProbability.mid < TOO_CLOSE

  const kindOf = (id: string | undefined) =>
    scenario.bowlers.find((b) => b.id === id)?.type ?? 'pace'
  const finish = useCallback(() => setPlaying(false), [])
  const playback = usePlayback(playing, kindOf(last?.bowlerId), speed, finish)
  const balls = useMemo(() => (last ? ballsOf(last, seed) : []), [last, seed])

  // The panel's contents change completely, so take keyboard and screen-reader users along.
  const step = `${picks.length}-${playing}`
  const previousStep = useRef(step)
  useEffect(() => {
    if (previousStep.current === step) return
    previousStep.current = step
    heading.current?.focus({ preventScroll: true })
    panel.current?.scrollTo(0, 0)
    window.scrollTo(0, 0)
  }, [step])

  const change = (next: Game) => {
    setGame(next)
    setDew(dewFor(scenario, next))
    setPreviewId(null)
    setPlaying(false)
  }
  const choose = (bowlerId: string) => {
    // Links carry whole per cents, so play with what a link can repeat.
    const rounded = Math.round(dew * 100) / 100
    change({ ...game, picks: [...picks, { bowlerId, dew: rounded }] })
    setPlaying(!reducedMotion)
  }
  const undo = () => change({ ...game, picks: picks.slice(0, -1) })
  const restart = () => change({ ...game, picks: [] })

  // While an over plays, the scoreboard counts through it ball by ball.
  const bowled = balls.slice(0, playback.landed)
  const shown =
    playing && last
      ? {
          runs: last.before.runs + bowled.reduce((n, b) => n + b.runs, 0),
          wickets: last.before.wickets + bowled.filter((b) => b.wicket).length,
          elapsed: last.before.elapsed + (last.seconds * playback.landed) / 6,
          overs: `${last.before.oversCompleted}.${playback.landed}`,
        }
      : { ...state, overs: String(state.oversCompleted) }

  const preview = playing ? undefined : options.find((o) => o.id === previewId)
  const risk = (preview ?? best)?.penaltyRisk
  const penalised = playing
    ? Boolean(last?.penalised)
    : result
      ? played.some((o) => o.penalised)
      : finalOverPenalised(scenario, state, extraSeconds, rules)
  const status: ClockStatus = penalised
    ? 'late'
    : !result && risk && risk.mid >= TIGHT_RISK
      ? 'tight'
      : 'safe'
  const allowance = allowanceOf(scenario, extraSeconds, rules)
  const overrun = shown.elapsed - allowance
  const timeLeft = formatClock(allowance - shown.elapsed)
  const { target, scheduled_overs } = scenario.state
  const oversLeft = scheduled_overs - state.oversCompleted
  const dewMatters = scenario.bowlers.some((b) => b.dew_runs > 0)
  const restTaken = last ? last.after.timeoutTaken - last.before.timeoutTaken : 0

  return (
    <div className="grid flex-1 lg:grid-cols-[1fr_27rem] lg:h-[calc(100dvh-4.25rem)] lg:flex-none lg:grid-rows-[auto_minmax(0,1fr)]">
      <title>Captain’s decision | OverClock</title>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-y border-line px-5 py-3 sm:px-8 lg:col-span-2 lg:px-12">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl lg:text-4xl">Who bowls next?</h1>
            <SampleBadge
              isSample={scenario.is_sample}
              only={scenario.invented && 'times and penalty cost'}
            />
          </div>
          <p className="mt-1 text-sm">
            You captain {scenario.bowling_team}. {scenario.batting_team} are chasing {target}.
          </p>
          {picker}
        </div>
        <dl className="flex flex-wrap gap-x-7 gap-y-2">
          <Figure term="Score">
            {shown.runs}/{shown.wickets}
          </Figure>
          <Figure term="Overs">{shown.overs}</Figure>
          <Figure term={overrun > 0 ? 'Past the limit' : 'Time left'}>
            {overrun > 0 ? formatClock(overrun) : timeLeft}
          </Figure>
          <Figure
            term={
              preview
                ? `Penalty risk, ${nameOf(scenario, preview.id)}`
                : result
                  ? 'Final over'
                  : 'Penalty risk'
            }
          >
            {penalised || result || playing || !risk ? (
              <StatusMark status={status} words={result && !penalised ? 'No penalty' : undefined} />
            ) : (
              <span className="flex items-center gap-2.5">
                <StatusMark status={status} hideWords />
                {percent(risk.mid)}
                <span className="font-sans text-sm font-normal text-muted">
                  {percentRange(risk)}
                </span>
              </span>
            )}
          </Figure>
        </dl>
      </div>

      <div className="z-1 h-[36dvh] bg-night lg:h-auto [@media(min-height:640px)]:sticky [@media(min-height:640px)]:top-0">
        <Scene
          remaining={ringRemaining(shown.elapsed, allowance)}
          after={preview && ringRemaining(state.elapsed + preview.seconds.mid, allowance)}
          status={status}
          penalised={penalised}
          initialCamera={playing ? 'broadcast' : 'tactical'}
          views={VIEWS}
          kind={kindOf(playing ? last?.bowlerId : (preview ?? best)?.id)}
          shot={(balls[playback.ball]?.runs ?? 0) >= 4 ? 'drive' : 'defend'}
          dew={playing ? (picks[picks.length - 1]?.dew ?? dew) : dew}
          atRef={playback.timeRef}
          label={`Plan of the ground with ${timeLeft} left on the clock.${
            penalised ? ' Penalty: one fewer fielder may guard the boundary.' : ''
          }`}
        />
      </div>

      <div ref={panel} className="bg-night px-5 py-5 sm:px-8 lg:overflow-y-auto lg:px-6">
        {playing && last ? (
          <OverInPlay
            over={last}
            bowler={bowlerOf(scenario, last.bowlerId)}
            balls={balls}
            landed={playback.landed}
            speed={speed}
            onSpeed={setSpeed}
            onSkip={finish}
            headingRef={heading}
          />
        ) : result ? (
          <EndScreen
            scenario={scenario}
            game={game}
            played={played}
            headingRef={heading}
            onUndo={undo}
            onRestart={restart}
            onNew={() => change({ seed: newSeed(), extraSeconds: 0, picks: [] })}
          />
        ) : (
          <>
            <h2 ref={heading} tabIndex={-1} className="text-3xl outline-none">
              Choose who bowls over {state.oversCompleted + 1}
            </h2>
            {query.has('s') && !shared && picks.length === 0 && (
              <p className="mt-2">That link is not a legal innings, so this is a new one.</p>
            )}
            {last && (
              <p className="mt-2">
                {nameOf(scenario, last.bowlerId)}’s over: {last.runs} runs
                {last.wickets > 0 &&
                  `, ${last.wickets} wicket${last.wickets === 1 ? '' : 's'}`} in{' '}
                {formatClock(last.seconds)}.
                {restTaken > 0 && ` Then a ${formatClock(restTaken)} time-out.`}
              </p>
            )}
            <p className="mt-2">
              {scenario.batting_team} need {target - state.runs} from {oversLeft}{' '}
              {oversLeft === 1 ? 'over' : 'overs'}.
              {penalised &&
                ` This over starts late, so only ${rules.fielding.max_outside_penalty} fielders may guard the boundary.`}
            </p>
            <p className="mt-2">{reasonFor(options, scenario.bowlers)}</p>
            <div className="mt-4 grid grid-cols-2 gap-5">
              {dewMatters && (
                <Slider
                  label="Dew now"
                  value={Math.round(dew * 100)}
                  max={100}
                  step={5}
                  text={dewWords(dew)}
                  onChange={(v) => setDew(v / 100)}
                />
              )}
              <Slider
                label="Extra time"
                value={extraSeconds}
                max={MAX_EXTRA_SECONDS}
                step={30}
                text={extraSeconds === 0 ? 'None' : formatClock(extraSeconds)}
                onChange={(v) => setGame({ ...game, extraSeconds: v })}
              />
            </div>
            <ul className="mt-4 space-y-2">
              {eligibilityNow(scenario, state, rules).map((e) => (
                <BowlerCard
                  key={e.id}
                  bowler={bowlerOf(scenario, e.id)}
                  eligibility={e}
                  option={options.find((o) => o.id === e.id)}
                  isPick={!level && options.length > 1 && best?.id === e.id}
                  onPreview={setPreviewId}
                  onChoose={choose}
                />
              ))}
            </ul>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className={actionClass}
                disabled={picks.length === 0}
                onClick={undo}
              >
                Undo
              </button>
              <button
                type="button"
                className={actionClass}
                disabled={picks.length === 0}
                onClick={restart}
              >
                Restart
              </button>
            </div>
            <p className="mt-4 text-sm text-muted">
              Each option plays out the rest of the innings {TRIALS.toLocaleString('en')} times.{' '}
              {scenario.invented
                ? 'The score and bowlers are from the real match, and expected runs and wickets are learned from earlier seasons. The time used so far, over times and the cost of a penalty are invented, because nobody publishes them. Today’s over-rate rules are used, even for older matches.'
                : 'All rates are invented.'}{' '}
              Win and penalty ranges show how far the answer moves if those rates are wrong.{' '}
              {dewMatters
                ? 'Dew is assumed to keep building.'
                : 'There is no dew control here, because the real matches show no sign that dew costs spinners more than pace bowlers.'}{' '}
              Extra time is what the umpires allow for injuries and reviews.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

/** Dew for the next over: what you last set, plus one over of build-up. */
function dewFor(scenario: Scenario, { picks }: Game): number {
  const last = picks[picks.length - 1]
  return last ? dewAfter(scenario, last.dew, 1) : scenario.state.dew
}

const dewWords = (dew: number) =>
  dew < 0.15 ? 'Dry' : dew < 0.45 ? 'Light' : dew < 0.75 ? 'Damp' : 'Heavy'

function bowlerOf(scenario: Scenario, id: string) {
  const bowler = scenario.bowlers.find((b) => b.id === id)
  if (!bowler) throw new Error(`unknown bowler ${id}`)
  return bowler
}
const nameOf = (scenario: Scenario, id: string) => bowlerOf(scenario, id).name

function Figure({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{term}</dt>
      <dd className="clock flex h-9 items-center text-3xl leading-none font-semibold">
        {children}
      </dd>
    </div>
  )
}

function Slider({
  label,
  value,
  max,
  step,
  text,
  onChange,
}: {
  label: string
  value: number
  max: number
  step: number
  text: string
  onChange: (value: number) => void
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between gap-2">
        <span className="text-muted">{label}</span>
        <span className="font-semibold">{text}</span>
      </span>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        aria-valuetext={text}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 h-8 w-full accent-floodlight"
      />
    </label>
  )
}
