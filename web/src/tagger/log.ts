import { DELAY_TYPES, type BowlerType, type DelayType, type TaggedOver } from './api'

/** Everything recorded is a list of key presses. Overs, delays and warnings are worked out from it. */
export interface TagEvent {
  id: number
  kind: 'start' | 'end' | DelayType
  /** Whole seconds on the replay's own clock. */
  at: number
  /** On `start` events: who bowled the over, when it differs from the scorecard. */
  bowler?: string
  type?: BowlerType
}

export interface LoggedDelay {
  type: DelayType
  from: number
  /** Null while it is still going. */
  to: number | null
}

export interface LoggedOver {
  over: number
  startId: number
  bowler: string | undefined
  type: BowlerType | undefined
  start: number
  end: number | null
  wickets: number
  delays: LoggedDelay[]
}

/** Shorter than this cannot be a real over. From the brief. */
export const SHORTEST_OVER = 60
const LONGEST_OVER = 15 * 60
const LONGEST_GAP = 4 * 60

export const isDelay = (kind: TagEvent['kind']): kind is DelayType =>
  (DELAY_TYPES as readonly string[]).includes(kind)

export const DELAY_LABEL: Record<DelayType, string> = {
  wicket: 'Wicket',
  review: 'Review',
  timeout: 'Time-out',
  injury: 'Injury',
  other: 'Other delay',
}

export interface Reading {
  /** What each press meant, by event id. */
  labels: Record<number, string>
  overs: LoggedOver[]
  /** Presses that made no sense, such as an end with no start. */
  strays: { id: number; problem: string }[]
  running: { over: LoggedOver | null; delay: LoggedDelay | null }
}

/**
 * Reads the presses in time order. A delay key starts a delay and the same key ends it; the next
 * over starting, or another delay, ends it too. A delay between overs belongs to the over before.
 */
export function readLog(events: readonly TagEvent[]): Reading {
  const overs: LoggedOver[] = []
  const strays: Reading['strays'] = []
  const labels: Reading['labels'] = {}
  let delay: LoggedDelay | null = null
  const close = (at: number) => {
    if (delay) delay.to = at
    delay = null
  }
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const last = overs.at(-1)
    const open = last && last.end === null ? last : null
    if (e.kind === 'start') {
      if (open) {
        strays.push({ id: e.id, problem: `Over ${open.over} has not ended yet` })
        continue
      }
      close(e.at)
      labels[e.id] = `Over ${overs.length + 1} starts`
      overs.push({
        over: overs.length + 1,
        startId: e.id,
        bowler: e.bowler,
        type: e.type,
        start: e.at,
        end: null,
        wickets: 0,
        delays: [],
      })
    } else if (e.kind === 'end') {
      if (!open) {
        strays.push({ id: e.id, problem: 'An over ended but none had started' })
        continue
      }
      close(e.at)
      open.end = e.at
      labels[e.id] = `Over ${open.over} ends`
    } else if (!last) {
      strays.push({ id: e.id, problem: 'This is before the first over, so it is not counted' })
    } else {
      const running: LoggedDelay | null = delay
      close(e.at)
      const ends = (running as LoggedDelay | null)?.type === e.kind
      labels[e.id] = ends ? `${DELAY_LABEL[e.kind]}: play restarts` : DELAY_LABEL[e.kind]
      if (ends) continue
      delay = { type: e.kind, from: e.at, to: null }
      last.delays.push(delay)
      if (e.kind === 'wicket') last.wickets++
    }
  }
  const last = overs.at(-1)
  for (const s of strays) labels[s.id] = 'Not counted'
  return {
    overs,
    strays,
    labels,
    running: { over: last && last.end === null ? last : null, delay },
  }
}

export interface ScorecardHint {
  bowler: string
  wickets: number
}

export interface Warning {
  /** Null when it is about the innings as a whole. */
  over: number | null
  text: string
}

/** Things that look wrong. They never stop you tagging. */
export function warningsFor(
  { overs, strays }: Reading,
  scheduledOvers: number,
  card: readonly ScorecardHint[] = [],
): Warning[] {
  const found: Warning[] = strays.map((s) => ({ over: null, text: s.problem }))
  if (overs.length > scheduledOvers)
    found.push({ over: null, text: `More than ${scheduledOvers} overs are logged` })
  overs.forEach((o, i) => {
    const warn = (text: string) => found.push({ over: o.over, text })
    if (o.end !== null) {
      const seconds = o.end - o.start
      if (seconds < SHORTEST_OVER)
        warn(`Lasted ${seconds} seconds. No over is shorter than ${SHORTEST_OVER}`)
      if (seconds > LONGEST_OVER) warn('Lasted more than 15 minutes. Was an end missed?')
      const expected = card[i]
      if (expected && expected.wickets !== o.wickets)
        warn(`${o.wickets} wickets logged, but the scorecard has ${expected.wickets}`)
    }
    const next = overs[i + 1]
    if (next && o.end !== null) {
      const explained = o.delays.reduce(
        (sum, d) => sum + Math.max(0, (d.to ?? next.start) - Math.max(d.from, o.end ?? 0)),
        0,
      )
      if (next.start - o.end - explained > LONGEST_GAP)
        warn('More than 4 minutes pass before the next over with no delay logged')
    }
    if (o.delays.some((d) => d.to !== null && d.to <= d.from))
      warn('A delay lasted no time, so it is left out')
  })
  return found
}

/** Finished overs, timed from the first ball. An over still being bowled is left out. */
export function toTaggedOvers(
  overs: readonly LoggedOver[],
  card: readonly ScorecardHint[] = [],
): TaggedOver[] {
  const origin = overs[0]?.start ?? 0
  return overs.flatMap((o, i) => {
    if (o.end === null || o.end <= o.start) return []
    return [
      {
        over: o.over,
        bowler: o.bowler?.trim() || card[i]?.bowler || null,
        bowler_type: o.type ?? null,
        start_seconds: o.start - origin,
        end_seconds: o.end - origin,
        wickets: o.wickets,
        delays: o.delays.flatMap((d) =>
          d.to !== null && d.to > d.from
            ? [{ type: d.type, start_seconds: d.from - origin, seconds: d.to - d.from }]
            : [],
        ),
      },
    ]
  })
}

/** Turns a saved innings back into key presses, so it can be edited like a new one. */
export function toEvents(overs: readonly TaggedOver[], replayStart: number): TagEvent[] {
  const events: Omit<TagEvent, 'id'>[] = []
  overs.forEach((o, i) => {
    const nextStart = overs[i + 1]?.start_seconds
    events.push({
      kind: 'start',
      at: o.start_seconds,
      ...(o.bowler && { bowler: o.bowler }),
      ...(o.bowler_type && { type: o.bowler_type }),
    })
    const during: typeof events = []
    const after: typeof events = []
    o.delays.forEach((d, k) => {
      const to = d.start_seconds + d.seconds
      const list = d.start_seconds >= o.end_seconds ? after : during
      list.push({ kind: d.type, at: d.start_seconds })
      // Closing presses are only needed where nothing else would close the delay.
      const closedByNext = o.delays[k + 1]?.start_seconds === to && o.delays[k + 1]?.type !== d.type
      const closedByOver = to === (list === after ? nextStart : o.end_seconds)
      if (!closedByNext && !closedByOver) list.push({ kind: d.type, at: to })
    })
    events.push(...during, { kind: 'end', at: o.end_seconds }, ...after)
  })
  return events.map((e, id) => ({ ...e, at: e.at + replayStart, id }))
}

/** Fills in a bowler's type wherever the same name appears without one. */
export function withKnownTypes(
  overs: readonly LoggedOver[],
  card: readonly ScorecardHint[],
  known: Readonly<Record<string, BowlerType>>,
): LoggedOver[] {
  const nameOf = (o: LoggedOver, i: number) => o.bowler?.trim() || card[i]?.bowler || ''
  const types: Record<string, BowlerType> = { ...known }
  overs.forEach((o, i) => {
    if (o.type) types[nameOf(o, i)] = o.type
  })
  return overs.map((o, i) => ({ ...o, type: o.type ?? types[nameOf(o, i)] }))
}

/** Spreadsheets run cells that start like a formula, so those get a leading apostrophe. */
function cell(value: string | number | null): string {
  if (typeof value === 'number') return String(value)
  const text = value ?? ''
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export interface CsvDetails {
  title: string
  venue: string
  playedOn: string
  number: number
  battingTeam: string
  bowlingTeam: string
}

export function toCsv(details: CsvDetails, overs: readonly TaggedOver[]): string {
  const { title, venue, playedOn, number, battingTeam, bowlingTeam } = details
  const head = ['match', 'venue', 'date', 'innings', 'batting_team', 'bowling_team']
  const columns = ['over', 'bowler', 'bowler_type', 'start_seconds', 'end_seconds', 'seconds']
  const lines = overs.map((o) => [
    title,
    venue,
    playedOn,
    number,
    battingTeam,
    bowlingTeam,
    o.over,
    o.bowler,
    o.bowler_type,
    o.start_seconds,
    o.end_seconds,
    o.end_seconds - o.start_seconds,
    o.wickets,
    ...DELAY_TYPES.map((type) =>
      o.delays.reduce((sum, d) => sum + (d.type === type ? d.seconds : 0), 0),
    ),
  ])
  const header = [...head, ...columns, 'wickets', ...DELAY_TYPES.map((t) => `${t}_seconds`)]
  return [header, ...lines].map((line) => line.map(cell).join(',')).join('\r\n') + '\r\n'
}
