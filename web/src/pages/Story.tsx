import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { SampleBadge } from '../components/SampleBadge'
import { Scene, useReducedMotion } from '../components/Scene'
import { useResults, useScenario, useStory } from '../data/queries'
import { formatClock, inningsAllowance } from '../domain/clock'
import { forecast, TRIALS } from '../domain/forecast'
import { openingState } from '../domain/innings'
import { rules } from '../domain/rules'
import { directionAt, sameView, SCREENS, type StoryNumbers } from '../story/direct'
import { Plan } from '../story/Plan'
import { percent, percentRange } from './decide/format'

const { max_outside_normal: normal, max_outside_penalty: reduced } = rules.fielding
const allowance = inningsAllowance(
  {
    scheduledOvers: rules.innings.scheduled_overs,
    extraSeconds: 0,
    cutoffTest: rules.cutoff.test,
  },
  rules,
)
const perOver = rules.innings.seconds_per_over_lost

const TITLES = [
  'The clock',
  'Where time goes',
  'The penalty',
  'The obvious fix',
  'The catch',
  'The answer',
  'Your turn',
] as const

const LABELS = [
  'A bowler runs in and bowls. The boundary rope is a glowing ring that starts to burn away.',
  'The bowler walks back, fielders change position and a fielder asks for a review.',
  'The rope is red. One fielder has left the boundary, and the ball is hit through the gap.',
  'A pace bowler with a long run-up beside a spin bowler with a short one.',
  'The path of a dry ball, which turns, beside the path of a wet ball, which goes straighter.',
  'Hundreds of possible ball paths spread from the bat, then fade until one is left.',
  'The ground from the captain’s position, waiting for a decision.',
] as const

/** Used for staging until the file arrives; these are never shown as figures. */
const STAGING: StoryNumbers = { paceSeconds: 255, spinSeconds: 215 }

export default function Story() {
  const { data } = useStory()
  const numbers = useMemo<StoryNumbers>(
    () =>
      data ? { paceSeconds: data.over_seconds.pace, spinSeconds: data.over_seconds.spin } : STAGING,
    [data],
  )
  const still = useReducedMotion()
  const sections = useRef<HTMLDivElement>(null)
  const headRef = useRef(0)
  const frameRef = useRef(directionAt(0, STAGING).frame)
  const atRef = useRef<number | null>(null)
  const [view, setView] = useState(() => directionAt(0, STAGING, still).view)

  useEffect(() => {
    const show = (playhead: number) => {
      headRef.current = playhead
      const next = directionAt(playhead, numbers, still)
      frameRef.current = next.frame
      atRef.current = next.frame.time
      setView((now) => (sameView(now, next.view) ? now : next.view))
    }
    show(headRef.current)
    let stop: (() => void) | undefined
    let left = false
    // Loaded after the text, so the headline never waits for it.
    void import('../story/scroll').then(({ followScroll }) => {
      if (!left && sections.current) stop = followScroll(sections.current, show)
    })
    return () => {
      left = true
      stop?.()
    }
  }, [numbers, still])

  const label = LABELS[view.scene] ?? ''
  const lost = data?.lost_seconds
  const causes: (readonly [string, number])[] | undefined = lost && [
    ['Walking back to bowl', lost.walk_back],
    ['Moving the fielders', lost.field_change],
    ['Asking for a review', lost.review],
  ]

  return (
    <div className="flex-1 lg:grid lg:grid-cols-[minmax(24rem,31rem)_1fr]">
      <title>OverClock: the clock is a fielder too</title>
      <div className="sticky top-0 z-1 flex h-[42svh] flex-col bg-night lg:order-2 lg:h-svh">
        <Progress scene={view.scene} />
        <div className="relative min-h-0 flex-1">
          <Scene
            camera={view.camera}
            kind={view.kind}
            shot={view.shot}
            remaining={view.remaining}
            status={view.status}
            penalised={view.penalised}
            dew={view.dew}
            at={
              still ? (directionAt(view.scene, numbers, true).frame.time ?? undefined) : undefined
            }
            atRef={atRef}
            story={{ frameRef, split: view.split, paths: view.paths, scene: view.scene }}
            label={label}
            plan={<Plan view={view} label={label} />}
          />
          {still && <div key={view.scene} className="scene-fade" aria-hidden="true" />}
          {view.split && <Stopwatches view={view} isSample={data?.is_sample ?? false} />}
        </div>
      </div>

      <div ref={sections} className="lg:order-1">
        <Section index={0}>
          <h1 className="text-4xl sm:text-6xl xl:text-7xl">
            90 minutes. 20&nbsp;overs. The clock is a fielder too.
          </h1>
          <p>
            In T20 cricket, one team bowls 20 overs of six balls each. It gets about{' '}
            {Math.round(allowance / 60)} minutes. The glowing rope around the field is the time
            left, and it is already burning.
          </p>
          <p className="text-muted">Scroll to play. Scroll back to rewind.</p>
        </Section>

        <Section index={1}>
          <h2>Where the time goes</h2>
          <p>
            Each over gets about {formatClock(perOver)}. Most of it is not spent bowling. In a slow
            over it can go like this:
          </p>
          {data && causes && (
            <>
              <SampleBadge isSample={data.is_sample} />
              <ul className="space-y-2.5">
                {causes.map(([cause, seconds], i) => (
                  <li key={cause} aria-current={(view.scene === 1 && view.beat === i) || undefined}>
                    <span className="flex justify-between gap-4">
                      <span className={view.beat === i && view.scene === 1 ? 'font-semibold' : ''}>
                        {cause}
                      </span>
                      <span className="clock text-xl font-semibold">{seconds} seconds</span>
                    </span>
                    <span className="mt-1 block h-2 bg-line" aria-hidden="true">
                      <span
                        className={`block h-full origin-left transition-transform duration-500 motion-reduce:transition-none ${
                          view.scene > 1 || (view.scene === 1 && view.beat >= i) ? '' : 'scale-x-0'
                        } bg-floodlight`}
                        style={{ width: percent(seconds / perOver) }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>

        <Section index={2}>
          <h2>Late? You lose a fielder on the rope.</h2>
          <p>
            If the last over starts late, only {reduced} fielders may guard the boundary instead of{' '}
            {normal}. That leaves a gap in the over where batters swing hardest.
          </p>
          <p>A ball that crosses the rope is worth 4 or 6 runs. That can decide a match.</p>
        </Section>

        <Section index={3}>
          <h2>Spin is quicker. So just bowl spin?</h2>
          <p>
            Pace bowlers run in fast from a long way back. Spin bowlers take a few steps and turn
            the ball instead. Less running means a quicker over.
          </p>
          {data && (
            <>
              <SampleBadge isSample={data.is_sample} />
              <dl className="flex gap-10">
                {(['pace', 'spin'] as const).map((kind) => (
                  <div key={kind}>
                    <dt className="text-base text-muted">One {kind} over</dt>
                    <dd className="clock text-4xl font-semibold">
                      {formatClock(data.over_seconds[kind])}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </Section>

        <Section index={4}>
          <h2>At night, the ball gets wet.</h2>
          <p>
            Dew settles on the grass in the evening. A wet ball is hard to grip, so a spinner’s ball
            tends to turn less and gets easier to hit.
          </p>
          <ul className="space-y-1 text-base">
            <li className="flex items-center gap-3">
              <span
                className="w-10 border-t-3 border-dashed border-floodlight"
                aria-hidden="true"
              />
              Dashed: a dry ball turns
            </li>
            <li className="flex items-center gap-3">
              <span className="w-10 border-t-4 border-floodlight" aria-hidden="true" />
              Solid: a wet ball goes straighter
            </li>
          </ul>
          <p>So the quick choice can cost runs, and the safe choice can cost time.</p>
          <DewFinding />
        </Section>

        <Section index={5}>
          <h2>So we play out the rest of the innings thousands of times.</h2>
          <p>
            For each bowler, a computer plays the remaining overs {TRIALS.toLocaleString('en')}{' '}
            times, counts how often the bowling team wins, and compares.
          </p>
          <Answer />
        </Section>

        <Section index={6}>
          <h2>Your turn.</h2>
          <p>Eight overs left. Time is short and the dew is building. Who bowls next?</p>
          <Link
            to="/decide"
            className="inline-flex min-h-12 items-center self-start rounded-sm bg-floodlight px-6 text-lg font-semibold text-night hover:bg-white"
          >
            Take the captaincy
          </Link>
        </Section>
      </div>
    </div>
  )
}

function Section({ index, children }: { index: number; children: ReactNode }) {
  return (
    <section
      id={`scene-${index + 1}`}
      className="scroll-mt-[42svh] lg:scroll-mt-0"
      style={{ minHeight: `${(SCREENS[index] ?? 1) * 100}svh` }}
    >
      <div className="sticky top-[42svh] flex min-h-[58svh] flex-col justify-start gap-3 px-5 py-6 sm:px-8 lg:top-0 lg:min-h-svh lg:justify-center lg:gap-5 lg:py-10 lg:pl-12 lg:text-lg [&_h2]:text-4xl lg:[&_h2]:text-6xl [&_p]:max-w-[44ch]">
        {children}
      </div>
    </section>
  )
}

/** Where you are, a link to every scene, and a way out. Always on screen. */
function Progress({ scene }: { scene: number }) {
  return (
    <nav
      aria-label="Story"
      className="flex shrink-0 flex-wrap items-center gap-x-4 border-b border-line px-4 py-1.5 lg:px-6"
    >
      <p className="w-44 flex-1 text-sm sm:flex-none">
        {scene + 1} of {TITLES.length}: <span className="font-semibold">{TITLES[scene]}</span>
      </p>
      <ol className="flex gap-1 max-sm:order-1 max-sm:basis-full sm:flex-1">
        {TITLES.map((title, i) => (
          <li key={title} className="flex-1">
            <a
              href={`#scene-${i + 1}`}
              title={title}
              aria-current={i === scene ? 'step' : undefined}
              className="flex h-7 items-center sm:h-10"
            >
              <span className="sr-only">
                Scene {i + 1}: {title}
              </span>
              <span
                aria-hidden="true"
                className={`w-full rounded-full ${i === scene ? 'h-2' : 'h-1'} ${i <= scene ? 'bg-floodlight' : 'bg-line'}`}
              />
            </a>
          </li>
        ))}
      </ol>
      <Link
        to="/decide"
        className="inline-flex min-h-10 items-center rounded-sm border border-floodlight px-3 text-sm font-semibold hover:bg-floodlight hover:text-night"
      >
        Skip to the decision
      </Link>
    </nav>
  )
}

function Stopwatches({
  view,
  isSample,
}: {
  view: { paceClock: number; spinClock: number }
  isSample: boolean
}) {
  return (
    <div
      className="pointer-events-none absolute inset-0 grid grid-cols-2"
      data-split
      aria-hidden="true"
    >
      {(
        [
          ['Pace', view.paceClock],
          ['Spin', view.spinClock],
        ] as const
      ).map(([name, seconds]) => (
        <div key={name} className="border-line p-3 first:border-r-2 sm:p-5">
          <div className="inline-block rounded-sm bg-night px-3 py-2">
            <p className="text-sm">{name}</p>
            <p className="clock text-3xl leading-none font-semibold sm:text-5xl">
              {formatClock(seconds)}
            </p>
            {isSample && <p className="mt-1 text-sm text-muted">Sample time</p>}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The scene shows what captains believe. This says what the matches show. */
function DewFinding() {
  const { data } = useResults()
  if (!data || data.dew.runs.low > 0) return null
  return (
    <p className="text-base text-muted">
      That is the common belief. We checked {data.dew.matches.toLocaleString('en')} real night
      matches against weather records and found no clear sign of it.{' '}
      <Link to="/method#dew" className="underline">
        See the check
      </Link>
    </p>
  )
}

/** The real simulator's answer for the sample match, not a number written for the story. */
function Answer() {
  const { data: scenario } = useScenario('sample-chase')
  const options = useMemo(
    () =>
      scenario ? forecast(scenario, openingState(scenario), scenario.state.dew, 0, rules) : [],
    [scenario],
  )
  const [best, second] = options
  if (!scenario || !best || !second) return null
  const rows = [best, second].map((o) => ({
    ...o,
    bowler: scenario.bowlers.find((b) => b.id === o.id),
  }))
  return (
    <>
      <SampleBadge isSample={scenario.is_sample} />
      <table className="w-full max-w-[44ch] text-left text-base">
        <thead className="text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="py-1.5 font-normal">
              Next over
            </th>
            <th scope="col" className="py-1.5 font-normal">
              Chance to win
            </th>
            <th scope="col" className="py-1.5 font-normal">
              Penalty risk
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, bowler, winProbability, penaltyRisk }) => (
            <tr key={id} className="border-b border-line align-top">
              <th scope="row" className="py-2 font-semibold">
                {bowler?.name}
                <span className="block font-normal text-muted">{bowler?.type}</span>
              </th>
              {[winProbability, penaltyRisk].map((range, i) => (
                <td key={i} className="py-2">
                  <span className="clock text-2xl leading-none font-semibold">
                    {percent(range.mid)}
                  </span>
                  <span className="block text-sm text-muted">{percentRange(range)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
