/**
 * Writes invented, clearly flagged sample data to public/data.
 * Seeded, so the same code always writes the same bytes (CI checks this).
 * Nothing here is a finding: every rate below is a placeholder chosen to exercise the UI.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bowlerEligibility, type Eligibility } from '../src/domain/eligibility'
import { latestFinalOverStart, missesCutoff, projectedFinalOverStart } from '../src/domain/clock'
import { seeded } from '../src/domain/random'
import { rules } from '../src/domain/rules'
import {
  manifestSchema,
  matchSchema,
  sampleTimesSchema,
  scenarioSchema,
  storySchema,
  type BowlerType,
  type DelayType,
  type Innings,
  type Match,
  type Over,
  type ProbabilityRange,
} from '../src/data/schemas'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/data')

const TEAMS = {
  harbour: {
    name: 'Harbour Lanterns',
    bowlers: [
      ['ives', 'R. Ives', 'pace'],
      ['maro', 'T. Maro', 'pace'],
      ['quill', 'S. Quill', 'pace'],
      ['adeni', 'K. Adeni', 'spin'],
      ['voss', 'L. Voss', 'spin'],
      ['penn', 'J. Penn', 'pace'],
    ],
  },
  mesa: {
    name: 'Mesa Kites',
    bowlers: [
      ['brandt', 'O. Brandt', 'pace'],
      ['sorel', 'D. Sorel', 'pace'],
      ['okafor', 'E. Okafor', 'pace'],
      ['lindqvist', 'A. Lindqvist', 'spin'],
      ['tamsin', 'P. Tamsin', 'spin'],
      ['rook', 'C. Rook', 'pace'],
    ],
  },
} as const satisfies Record<
  string,
  { name: string; bowlers: readonly (readonly [string, string, BowlerType])[] }
>

type TeamKey = keyof typeof TEAMS

const BASE_SECONDS: Record<BowlerType, number> = { pace: 252, spin: 208 }

const round2 = (n: number) => Math.round(n * 100) / 100
const range = (mid: number, spread: number): ProbabilityRange => ({
  low: round2(Math.max(0, mid - spread)),
  mid: round2(Math.min(1, Math.max(0, mid))),
  high: round2(Math.min(1, mid + spread)),
})
const logistic = (x: number) => 1 / (1 + Math.exp(-x))

function makeInnings(
  random: () => number,
  number: 1 | 2,
  batting: TeamKey,
  bowling: TeamKey,
  target: number | null,
  /** Extra seconds per over, to make one innings run late. */
  drag: number,
): Innings {
  const bowlers = TEAMS[bowling].bowlers.map(([id, name, type]) => ({ id, name, type }))
  const load = new Map<string, number>(bowlers.map((b) => [b.id, 0]))
  const overs: Over[] = []
  const clock = { scheduledOvers: 20, extraSeconds: 0, cutoffTest: rules.cutoff.test }
  let now = 0
  let runs = 0
  let wickets = 0
  let timeoutTaken = 0
  let last: string | null = null

  for (let over = 1; over <= 20; over++) {
    const loads = bowlers.map((b) => ({ id: b.id, oversBowled: load.get(b.id) ?? 0 }))
    const legal: Eligibility[] = bowlerEligibility(loads, last, 21 - over, rules).filter(
      (e) => e.eligible,
    )
    // Pace is favoured at both ends of the innings and spin in the middle.
    const wanted: BowlerType = over <= 5 || over >= 16 ? 'pace' : 'spin'
    const preferred = legal.filter((e) => bowlers.find((b) => b.id === e.id)?.type === wanted)
    const pool = preferred.length > 0 ? preferred : legal
    const pick = pool[Math.floor(random() * pool.length)]
    const bowler = bowlers.find((b) => b.id === pick?.id)
    if (!bowler) throw new Error(`no legal bowler for over ${over}`)

    const delays: { type: DelayType; seconds: number }[] = []
    const wicketFell = wickets < 9 && random() < 0.28
    if (wicketFell) delays.push({ type: 'wicket', seconds: 55 + Math.floor(random() * 40) })
    if (random() < 0.12) delays.push({ type: 'review', seconds: 70 + Math.floor(random() * 60) })
    if (over === 7 || over === 14) delays.push({ type: 'timeout', seconds: 150 })

    const start = now
    const delaySeconds = delays.reduce((sum, d) => sum + d.seconds, 0)
    now += Math.round(BASE_SECONDS[bowler.type] + drag + (random() - 0.5) * 36) + delaySeconds
    let overRuns = Math.max(0, Math.round(8.2 + (random() - 0.5) * 13 + (over > 15 ? 2 : 0)))
    // A chase stops at the winning hit, so it can pass the target by at most five.
    if (target !== null) overRuns = Math.min(overRuns, target + 5 - runs)
    runs += overRuns
    wickets += wicketFell ? 1 : 0
    timeoutTaken += delays.some((d) => d.type === 'timeout') ? 150 : 0
    load.set(bowler.id, (load.get(bowler.id) ?? 0) + 1)
    last = bowler.id

    const slack =
      latestFinalOverStart(clock, rules) -
      projectedFinalOverStart(now, over, timeoutTaken, clock, rules)
    const oversLeft = 20 - over
    const pressure =
      target === null ? 8.4 - runs / over : (target - runs) / Math.max(1, oversLeft) - 9
    const spread = 0.03 + oversLeft * 0.006
    // From the end of the 19th over the start of the 20th is known, so nothing is uncertain.
    const finalOverStart = over === 20 ? start : now
    const penaltyRisk =
      over >= 19
        ? range(missesCutoff(finalOverStart, clock, rules) ? 1 : 0, 0)
        : range(logistic(-slack / (40 + oversLeft * 12)), spread)
    const chaseWon = target !== null && runs >= target
    const chaseLost = target !== null && !chaseWon && over === 20
    const winProbability =
      chaseWon || chaseLost
        ? range(chaseLost ? 1 : 0, 0)
        : range(logistic(pressure * 0.35 + (wickets - over * 0.28) * 0.3), spread)
    overs.push({
      over,
      bowler_id: bowler.id,
      start_seconds: start,
      end_seconds: now,
      runs: overRuns,
      wickets: wicketFell ? 1 : 0,
      delays,
      penalty_risk: penaltyRisk,
      win_probability: winProbability,
    })
    if (target !== null && runs >= target) break
  }
  return {
    number,
    batting_team: TEAMS[batting].name,
    bowling_team: TEAMS[bowling].name,
    scheduled_overs: 20,
    allowance_seconds: 0,
    target,
    bowlers,
    overs,
  }
}

function makeMatch(id: string, title: string, seed: number, drags: [number, number]): Match {
  const random = seeded(seed)
  const first = makeInnings(random, 1, 'mesa', 'harbour', null, drags[0])
  const total = first.overs.reduce((sum, o) => sum + o.runs, 0)
  const second = makeInnings(random, 2, 'harbour', 'mesa', total + 1, drags[1])
  return matchSchema.parse({
    schema_version: 1,
    is_sample: true,
    id,
    title,
    venue: 'Invented ground',
    innings: [first, second],
  })
}

const matches = [
  makeMatch('sample-001', 'Mesa Kites v Harbour Lanterns', 11, [4, 0]),
  makeMatch('sample-002', 'Mesa Kites v Harbour Lanterns, return match', 29, [-8, 2]),
]

const scenario = scenarioSchema.parse({
  schema_version: 1,
  is_sample: true,
  id: 'sample-chase',
  title: 'Defend 172 with eight overs left',
  batting_team: TEAMS.mesa.name,
  bowling_team: TEAMS.harbour.name,
  state: {
    scheduled_overs: 20,
    overs_completed: 12,
    runs: 98,
    wickets: 3,
    target: 173,
    elapsed_seconds: 3400,
    timeout_seconds_taken: 150,
    allowance_seconds: 0,
    last_bowler_id: 'adeni',
    dew: 0.3,
  },
  model: {
    seconds_per_wicket: 75,
    runs_lost_per_wicket: 0.4,
    death_from_over: 17,
    dew_rise_per_over: 0.05,
    penalty_runs: 4,
    timeout_after_over: 16,
    uncertainty: { seconds: 7, runs: 0.5 },
  },
  bowlers: [
    ['ives', 3, 268, 18, 7.6, 3.4, 0.4, 0.34, 1],
    ['maro', 2, 259, 16, 8.4, 3.8, 0.5, 0.28, 1.4],
    ['quill', 2, 274, 20, 8.1, 3.6, 0.4, 0.32, 1.8],
    ['adeni', 2, 212, 13, 7.2, 3.3, 2.2, 0.26, 3],
    ['voss', 2, 218, 14, 7.8, 3.9, 2.6, 0.3, 3.4],
    ['penn', 1, 251, 17, 9.3, 4.2, 0.6, 0.22, 2.2],
  ].map(([id, overs, sec, secSd, runs, runsSd, dew, wickets, death]) => {
    const player = TEAMS.harbour.bowlers.find((b) => b[0] === id)
    return {
      id,
      name: player?.[1],
      type: player?.[2],
      overs_bowled: overs,
      seconds: { mean: sec, sd: secSd },
      runs: { mean: runs, sd: runsSd },
      wickets,
      dew_runs: dew,
      death_runs: death,
    }
  }),
})

/** Real situations come from ml/ and are only listed here, ahead of the invented one. */
const folder = join(OUT, 'scenarios')
const real = readdirSync(folder)
  .filter((file) => !file.startsWith('sample'))
  // Names end with the date; newest first.
  .sort((a, b) => b.slice(-15).localeCompare(a.slice(-15)))
  .map((file) => scenarioSchema.parse(JSON.parse(readFileSync(join(folder, file), 'utf8'))))

const matchFolder = join(OUT, 'matches')
const realMatches = readdirSync(matchFolder)
  .filter((file) => !file.startsWith('sample'))
  .map((file) => matchSchema.parse(JSON.parse(readFileSync(join(matchFolder, file), 'utf8'))))
  // Titles end with the date; newest first.
  .sort((a, b) => b.title.slice(-10).localeCompare(a.title.slice(-10)))

const manifest = manifestSchema.parse({
  schema_version: 1,
  is_sample: true,
  matches: [...realMatches, ...matches].map(({ id, title }) => ({ id, title })),
  scenarios: [...real, scenario].map(({ id, title }) => ({ id, title })),
})

const story = storySchema.parse({
  schema_version: 1,
  is_sample: true,
  over_seconds: { pace: 258, spin: 212 },
  lost_seconds: { walk_back: 84, field_change: 25, review: 95 },
})

/** Seconds per over in the invented matches, for the Insights charts to show until real ones exist. */
function sampleTimes() {
  const innings = matches.flatMap((m) => m.innings)
  const overs = innings.flatMap((i) =>
    i.overs.map((o) => ({
      type: i.bowlers.find((b) => b.id === o.bowler_id)?.type,
      over: o.over,
      wicket: o.wickets > 0,
      review: o.delays.some((d) => d.type === 'review'),
      seconds:
        (o.end_seconds ?? 0) -
        (o.start_seconds ?? 0) -
        o.delays.filter((d) => d.type === 'timeout').reduce((sum, d) => sum + d.seconds, 0),
    })),
  )
  const group = (label: string, keep: (o: (typeof overs)[number]) => boolean) => {
    const s = overs
      .filter(keep)
      .map((o) => o.seconds)
      .sort((a, b) => a - b)
    const at = (q: number) => s[Math.round(q * (s.length - 1))]
    const mean = Math.round(s.reduce((a, b) => a + b, 0) / s.length)
    return { label, mean, low: at(0.1), high: at(0.9), overs: s.length }
  }
  return sampleTimesSchema.parse({
    schema_version: 1,
    is_sample: true,
    times: {
      innings: innings.length,
      overs: overs.length,
      type: [group('Pace', (o) => o.type === 'pace'), group('Spin', (o) => o.type === 'spin')],
      phase: [
        group('Overs 1 to 6', (o) => o.over <= 6),
        group('Overs 7 to 16', (o) => o.over > 6 && o.over < 17),
        group('Overs 17 to 20', (o) => o.over >= 17),
      ],
      wickets: [group('No wicket', (o) => !o.wicket), group('A wicket fell', (o) => o.wicket)],
      reviews: [group('No review', (o) => !o.review), group('A review', (o) => o.review)],
    },
  })
}

function write(path: string, data: unknown) {
  const file = join(OUT, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
  console.log(`wrote public/data/${path}`)
}

write('manifest.json', manifest)
write('story.json', story)
write('sample-times.json', sampleTimes())
for (const match of matches) write(`matches/${match.id}.json`, match)
write(`scenarios/${scenario.id}.json`, scenario)
