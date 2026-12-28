import { z } from 'zod'
import { rules } from '../domain/rules'
import { DELAY_TYPES, type MatchCard, type SavedInnings, type TaggedInnings } from './api'
import { STOPPED } from './clock'
import { readLog, toEvents, toTaggedOvers, withKnownTypes, type ScorecardHint } from './log'

const type = z.enum(['pace', 'spin'])

/** One innings being tagged. Saved in the browser after every change. */
const draftSchema = z.object({
  version: z.literal(1),
  /** Database id once saved. */
  savedId: z.number().nullable(),
  title: z.string(),
  venue: z.string(),
  playedOn: z.string(),
  number: z.union([z.literal(1), z.literal(2)]),
  battingTeam: z.string(),
  bowlingTeam: z.string(),
  scheduledOvers: z.number().int().min(1).max(20),
  allowanceSeconds: z.number().int().min(0),
  complete: z.boolean(),
  /** From the real scorecard, when the match came from Cricsheet. */
  card: z.array(z.object({ bowler: z.string(), wickets: z.number() })),
  knownTypes: z.record(z.string(), type),
  clock: z.object({
    base: z.number().min(0),
    since: z.number().nullable(),
    rate: z.number().positive(),
  }),
  events: z.array(
    z.object({
      id: z.number(),
      kind: z.enum(['start', 'end', ...DELAY_TYPES]),
      at: z.number().int().min(0),
      bowler: z.string().optional(),
      type: type.optional(),
    }),
  ),
})
export type Draft = z.infer<typeof draftSchema>

export const emptyDraft = (): Draft => ({
  version: 1,
  savedId: null,
  title: '',
  venue: '',
  playedOn: '',
  number: 1,
  battingTeam: '',
  bowlingTeam: '',
  scheduledOvers: rules.innings.scheduled_overs,
  allowanceSeconds: 0,
  complete: false,
  card: [],
  knownTypes: {},
  clock: STOPPED,
  events: [],
})

const cardHints = (card: MatchCard, number: number): ScorecardHint[] =>
  (card.innings.find((i) => i.number === number)?.overs ?? []).map(({ bowler, wickets }) => ({
    bowler,
    wickets,
  }))

export function draftFromCard(card: MatchCard, number: 1 | 2): Draft {
  const innings = card.innings.find((i) => i.number === number)
  return {
    ...emptyDraft(),
    title: card.title,
    venue: card.venue,
    playedOn: card.played_on,
    number,
    battingTeam: innings?.batting_team ?? '',
    bowlingTeam: innings?.bowling_team ?? '',
    scheduledOvers: innings?.target_overs ?? rules.innings.scheduled_overs,
    card: cardHints(card, number),
    knownTypes: card.bowler_types,
  }
}

export function draftFromSaved(saved: SavedInnings, card: MatchCard | null): Draft {
  const end = saved.overs.at(-1)?.end_seconds ?? 0
  return {
    ...emptyDraft(),
    savedId: saved.id,
    title: saved.match.title,
    venue: saved.match.venue,
    playedOn: saved.match.played_on,
    number: saved.number,
    battingTeam: saved.batting_team,
    bowlingTeam: saved.bowling_team,
    scheduledOvers: saved.scheduled_overs,
    allowanceSeconds: saved.allowance_seconds,
    complete: saved.complete,
    card: card ? cardHints(card, saved.number) : [],
    knownTypes: card?.bowler_types ?? {},
    clock: { ...STOPPED, base: saved.replay_start_seconds + end },
    events: toEvents(saved.overs, saved.replay_start_seconds),
  }
}

export const loggedOvers = (d: Draft) =>
  withKnownTypes(readLog(d.events).overs, d.card, d.knownTypes)

export function toInnings(d: Draft, complete: boolean): TaggedInnings {
  const overs = loggedOvers(d)
  return {
    match: { title: d.title.trim(), venue: d.venue.trim(), played_on: d.playedOn },
    number: d.number,
    batting_team: d.battingTeam.trim(),
    bowling_team: d.bowlingTeam.trim(),
    scheduled_overs: d.scheduledOvers,
    allowance_seconds: d.allowanceSeconds,
    replay_start_seconds: overs[0]?.start ?? 0,
    complete,
    overs: toTaggedOvers(overs, d.card),
  }
}

/** Details still missing before the innings can be saved, in plain words. */
export function missingDetails(d: Draft): string[] {
  return [
    d.title.trim() ? '' : 'match name',
    d.venue.trim() ? '' : 'venue',
    d.playedOn ? '' : 'date',
    d.battingTeam.trim() ? '' : 'batting team',
    d.bowlingTeam.trim() ? '' : 'bowling team',
    toTaggedOvers(readLog(d.events).overs).length > 0 ? '' : 'at least one finished over',
  ].filter(Boolean)
}

const KEY = 'overclock-tagger-draft'

export function loadDraft(): Draft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** False when the browser refuses, for example in a private window with no storage left. */
export function keepDraft(draft: Draft | null): boolean {
  try {
    if (draft) localStorage.setItem(KEY, JSON.stringify(draft))
    else localStorage.removeItem(KEY)
    return true
  } catch {
    return false
  }
}
