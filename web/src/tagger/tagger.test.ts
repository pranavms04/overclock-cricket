import { beforeEach, describe, expect, it } from 'vitest'
import type { MatchCard } from './api'
import {
  formatReplay,
  nudge,
  parseReplay,
  pause,
  readClock,
  resume,
  setRate,
  STOPPED,
} from './clock'
import {
  draftFromCard,
  draftFromSaved,
  emptyDraft,
  keepDraft,
  loadDraft,
  loggedOvers,
  missingDetails,
  toInnings,
} from './draft'
import { readLog, toCsv, toEvents, toTaggedOvers, warningsFor, type TagEvent } from './log'

const press = (...presses: [TagEvent['kind'], number][]): TagEvent[] =>
  presses.map(([kind, at], id) => ({ id, kind, at }))

const innings = press(
  ['start', 500],
  ['wicket', 560],
  ['wicket', 630],
  ['end', 750],
  ['timeout', 755],
  ['start', 905],
  ['review', 950],
  ['injury', 1010],
  ['end', 1200],
)

describe('reading the log', () => {
  it('works out overs, wickets and delays from key presses', () => {
    const { overs, strays, running } = readLog(innings)
    expect(strays).toEqual([])
    expect(running).toEqual({ over: null, delay: null })
    expect(overs.map((o) => [o.over, o.start, o.end, o.wickets])).toEqual([
      [1, 500, 750, 1],
      [2, 905, 1200, 0],
    ])
    // The time-out between overs belongs to over 1; the injury ends the review; the over ends it.
    expect(overs[0]?.delays).toEqual([
      { type: 'wicket', from: 560, to: 630 },
      { type: 'timeout', from: 755, to: 905 },
    ])
    expect(overs[1]?.delays).toEqual([
      { type: 'review', from: 950, to: 1010 },
      { type: 'injury', from: 1010, to: 1200 },
    ])
  })

  it('undo is just dropping the last press', () => {
    const undone = readLog(innings.slice(0, -1))
    expect(undone.running.over?.over).toBe(2)
    expect(undone.running.delay?.type).toBe('injury')
  })

  it('reports presses that make no sense and carries on', () => {
    const { overs, strays } = readLog(
      press(['review', 1], ['end', 5], ['start', 10], ['start', 50], ['end', 200]),
    )
    expect(strays.map((s) => s.id)).toEqual([0, 1, 3])
    expect(overs).toHaveLength(1)
  })
})

describe('warnings', () => {
  const texts = (events: TagEvent[], overs = 20, card = [{ bowler: 'A', wickets: 0 }]) =>
    warningsFor(readLog(events), overs, card).map((w) => w.text)

  it('stays quiet for a normal innings', () => {
    expect(warningsFor(readLog(innings), 20)).toEqual([])
  })
  it('flags an over shorter than 60 seconds, but not one of exactly 60', () => {
    expect(texts(press(['start', 0], ['end', 59]))).toHaveLength(1)
    expect(texts(press(['start', 0], ['end', 60]))).toEqual([])
  })
  it('flags long overs, unexplained gaps and too many overs', () => {
    expect(texts(press(['start', 0], ['end', 901]))[0]).toMatch(/15 minutes/)
    const gap = press(['start', 0], ['end', 200], ['start', 500], ['end', 700])
    expect(texts(gap)[0]).toMatch(/4 minutes/)
    expect(texts(gap, 1)).toHaveLength(2)
  })
  it('compares wickets with the real scorecard', () => {
    const events = press(['start', 0], ['end', 200])
    expect(texts(events, 20, [{ bowler: 'A', wickets: 2 }])[0]).toMatch(/scorecard has 2/)
  })
})

describe('saving', () => {
  it('times everything from the first ball', () => {
    const [first, second] = toTaggedOvers(readLog(innings).overs)
    expect([first?.start_seconds, first?.end_seconds, second?.start_seconds]).toEqual([0, 250, 405])
    expect(first?.delays[0]).toEqual({ type: 'wicket', start_seconds: 60, seconds: 70 })
  })

  it('turns a saved innings back into the same overs', () => {
    const tricky = [
      innings,
      press(
        ['start', 9],
        ['review', 20],
        ['review', 40],
        ['review', 40],
        ['review', 50],
        ['end', 90],
      ),
      press(
        ['start', 0],
        ['end', 90],
        ['wicket', 95],
        ['wicket', 99],
        ['start', 120],
        ['end', 300],
      ),
      press(
        ['start', 0],
        ['end', 90],
        ['injury', 90],
        ['other', 100],
        ['start', 130],
        ['end', 300],
      ),
    ]
    for (const events of tricky) {
      const saved = toTaggedOvers(readLog(events).overs)
      const again = toEvents(saved, events[0]?.at ?? 0)
      expect(toTaggedOvers(readLog(again).overs)).toEqual(saved)
    }
  })

  it('leaves out an over that has not finished', () => {
    expect(toTaggedOvers(readLog(innings.slice(0, -1)).overs)).toHaveLength(1)
  })

  it('writes CSV that is safe to open in a spreadsheet', () => {
    const overs = toTaggedOvers(readLog(press(['start', 0], ['end', 200])).overs, [
      { bowler: '=HYPERLINK("x")', wickets: 0 },
    ])
    const csv = toCsv(
      {
        title: 'A, B',
        venue: 'V',
        playedOn: '2026-04-02',
        number: 1,
        battingTeam: 'A',
        bowlingTeam: 'B',
      },
      overs,
    )
    expect(csv.split('\r\n')[1]).toBe(
      `"A, B",V,2026-04-02,1,A,B,1,"'=HYPERLINK(""x"")",,0,200,200,0,0,0,0,0,0`,
    )
  })
})

describe('replay clock', () => {
  it('follows the replay through pauses, speeds and corrections', () => {
    let clock = resume(STOPPED, 0)
    expect(readClock(clock, 10_000)).toBe(10)
    clock = setRate(clock, 10_000, 2)
    expect(readClock(clock, 15_000)).toBe(20)
    clock = pause(clock, 15_000)
    expect(readClock(clock, 99_000)).toBe(20)
    clock = nudge(clock, 99_000, -5)
    expect(readClock(clock, 99_000)).toBe(15)
    expect(readClock(nudge(clock, 0, -100), 0)).toBe(0)
  })

  it('reads and writes replay times', () => {
    expect(formatReplay(3723.9)).toBe('1:02:03')
    expect(['1:02:03', '62:03', '3723', ' 0:00 '].map(parseReplay)).toEqual([3723, 3723, 3723, 0])
    for (const bad of ['', 'abc', '1:60', '1:2:3:4', '-5', '1:234'])
      expect(parseReplay(bad)).toBeNull()
  })
})

const card: MatchCard = {
  id: 1,
  title: 'Reds v Blues',
  venue: 'Ground',
  played_on: '2026-04-02',
  season: '2026',
  bowler_types: { 'S Pin': 'spin' },
  innings: [
    {
      number: 2,
      batting_team: 'Blues',
      bowling_team: 'Reds',
      target_overs: 12,
      overs: [
        { over: 1, bowler: 'S Pin', wickets: 1 },
        { over: 2, bowler: 'P Ace', wickets: 0 },
      ],
    },
  ],
}

describe('drafts', () => {
  beforeEach(() => localStorage.clear())

  it('starts from a real scorecard and fills in bowlers', () => {
    const draft = { ...draftFromCard(card, 2), events: innings }
    expect([draft.battingTeam, draft.scheduledOvers]).toEqual(['Blues', 12])
    expect(missingDetails(draft)).toEqual([])
    const saved = toInnings(draft, true)
    expect(saved.replay_start_seconds).toBe(500)
    expect(saved.overs.map((o) => [o.bowler, o.bowler_type])).toEqual([
      ['S Pin', 'spin'],
      ['P Ace', null],
    ])
    expect(toInnings(draftFromSaved({ ...saved, id: 4 }, card), true)).toEqual(saved)
  })

  it('applies a type to every over by the same bowler', () => {
    const events = innings.map((e) => ({ ...e }))
    Object.assign(events[0] ?? {}, { bowler: 'X', type: 'pace' })
    Object.assign(events[5] ?? {}, { bowler: 'X' })
    expect(loggedOvers({ ...emptyDraft(), events }).map((o) => o.type)).toEqual(['pace', 'pace'])
  })

  it('survives a reload and ignores damaged storage', () => {
    const draft = { ...draftFromCard(card, 2), events: innings, clock: resume(STOPPED, 5) }
    expect(keepDraft(draft)).toBe(true)
    expect(loadDraft()).toEqual(draft)
    localStorage.setItem('overclock-tagger-draft', '{"version":1')
    expect(loadDraft()).toBeNull()
  })
})
