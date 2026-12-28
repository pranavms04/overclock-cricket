import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { formatClock } from '../domain/clock'
import { api, ApiError, type BowlerType } from './api'
import {
  formatReplay,
  nudge,
  parseReplay,
  pause,
  readClock,
  resume,
  setRate,
  setTime,
} from './clock'
import { keepDraft, loggedOvers, missingDetails, toInnings, type Draft } from './draft'
import { DELAY_LABEL, isDelay, readLog, toCsv, warningsFor, type TagEvent } from './log'
import { button, Field, input } from './ui'

type Kind = TagEvent['kind']

const KEYS: readonly (readonly [key: string, kind: Kind, label: string])[] = [
  [' ', 'start', 'Start of over'],
  ['e', 'end', 'End of over'],
  ['w', 'wicket', DELAY_LABEL.wicket],
  ['r', 'review', DELAY_LABEL.review],
  ['t', 'timeout', DELAY_LABEL.timeout],
  ['i', 'injury', DELAY_LABEL.injury],
  ['d', 'other', DELAY_LABEL.other],
]
const keyName = (key: string) => (key === ' ' ? 'Space' : key.toUpperCase())

interface Props {
  initial: Draft
  /** Signed in, so saving to the database is possible. */
  online: boolean
  onSignedOut: () => void
  onClose: () => void
}

export function Workspace({ initial, online, onSignedOut, onClose }: Props) {
  const client = useQueryClient()
  const [draft, setDraft] = useState(initial)
  const [now, setNow] = useState(() => Date.now())
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [focused, setFocused] = useState(() => document.hasFocus())
  const [stored, setStored] = useState(true)
  const [lastSaved, setLastSaved] = useState(() =>
    initial.savedId === null ? '' : JSON.stringify(toInnings(initial, initial.complete)),
  )
  const panel = useRef<HTMLDivElement>(null)

  const reading = useMemo(() => readLog(draft.events), [draft.events])
  const overs = useMemo(() => loggedOvers(draft), [draft])
  const warnings = warningsFor(reading, draft.scheduledOvers, draft.card)
  const { over: runningOver, delay: runningDelay } = reading.running
  const time = readClock(draft.clock, now)
  const running = draft.clock.since !== null
  const missing = missingDetails(draft)
  const unsaved = JSON.stringify(toInnings(draft, draft.complete)) !== lastSaved

  const change = (next: Partial<Draft>) => {
    const updated = { ...draft, ...next }
    setDraft(updated)
    setStored(keepDraft(updated))
  }

  // The first save makes sure a freshly opened innings is kept too.
  useEffect(() => {
    keepDraft(initial)
    panel.current?.focus()
  }, [initial])

  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(timer)
  }, [running])

  useEffect(() => {
    const gained = () => setFocused(true)
    const lost = () => setFocused(false)
    window.addEventListener('focus', gained)
    window.addEventListener('blur', lost)
    return () => {
      window.removeEventListener('focus', gained)
      window.removeEventListener('blur', lost)
    }
  }, [])

  const togglePause = () => {
    const at = Date.now()
    setNow(at)
    change({ clock: running ? pause(draft.clock, at) : resume(draft.clock, at) })
    setMessage(running ? 'Clock paused' : 'Clock running')
  }

  const press = (kind: Kind) => {
    const at = Date.now()
    setNow(at)
    if (kind === 'start' && runningOver)
      return setMessage(`Over ${runningOver.over} has not ended yet. Press E first`)
    if (kind === 'end' && !runningOver) return setMessage('No over is running. Press Space first')
    if (isDelay(kind) && overs.length === 0)
      return setMessage('Press Space when the first over starts')
    const clock = draft.events.length === 0 && !running ? resume(draft.clock, at) : draft.clock
    const event: TagEvent = {
      id: Math.max(-1, ...draft.events.map((e) => e.id)) + 1,
      kind,
      at: Math.round(readClock(clock, at)),
    }
    const events = [...draft.events, event]
    change({ clock, events })
    setMessage(`${readLog(events).labels[event.id] ?? ''} at ${formatReplay(event.at)}`)
  }

  const undo = () => {
    const last = draft.events.at(-1)
    if (!last) return setMessage('Nothing to undo')
    change({ events: draft.events.slice(0, -1) })
    setMessage(`Undone: ${reading.labels[last.id] ?? ''}`)
  }

  const onKey = useRef<(e: KeyboardEvent) => void>(undefined)
  useEffect(() => {
    onKey.current = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !(e.target instanceof Element)) return
      if (e.target.closest('input, select, textarea')) return
      const key = e.key.toLowerCase()
      // Space must still work normally on a button or link reached with Tab.
      if (key === ' ' && e.target.closest('button, a, summary')) return
      const match = KEYS.find(([k]) => k === key)
      if (!match && key !== 'z' && key !== 'p') return
      e.preventDefault()
      if (match) press(match[1])
      else if (key === 'z') undo()
      else togglePause()
    }
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current?.(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  /** After a mouse click the keys go back to tagging; keyboard users keep their place. */
  const returnFocus = (e: MouseEvent) => {
    if (e.detail > 0 && e.target instanceof Element && e.target.closest('button'))
      panel.current?.focus({ preventScroll: true })
  }

  const editEvent = (id: number, next: Partial<TagEvent>) =>
    change({ events: draft.events.map((e) => (e.id === id ? { ...e, ...next } : e)) })

  const save = async (complete: boolean) => {
    const sending = toInnings(draft, complete)
    setSaving(true)
    setMessage('Saving…')
    try {
      const { id } = await api.save(sending, draft.savedId)
      setLastSaved(JSON.stringify(sending))
      // Keys pressed while this was in flight must not be lost, so only these two change.
      setDraft((latest) => {
        const updated = { ...latest, savedId: id, complete }
        keepDraft(updated)
        return updated
      })
      void client.invalidateQueries({ queryKey: ['tagger', 'saved'] })
      setMessage(complete ? 'Saved and marked as finished' : 'Draft saved to the database')
    } catch (error) {
      const text = error instanceof Error ? error.message : 'unknown problem'
      setMessage(`Not saved to the database: ${text}. Your work is still in this browser`)
      if (error instanceof ApiError && error.status === 401) onSignedOut()
    } finally {
      setSaving(false)
    }
  }

  const download = () => {
    const { overs: rows } = toInnings(draft, false)
    const url = URL.createObjectURL(new Blob([toCsv(draft, rows)], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `overclock-${draft.playedOn || 'innings'}-${draft.number}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const close = () => {
    if (
      !unsaved ||
      draft.events.length === 0 ||
      window.confirm('Discard changes not saved to the database?')
    )
      onClose()
  }

  return (
    <div
      ref={panel}
      tabIndex={-1}
      role="group"
      aria-label="Tagging"
      onClick={returnFocus}
      className="space-y-8 outline-none"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl">
            {draft.title || 'New innings'}
            {draft.title && `, innings ${draft.number}`}
          </h2>
          {draft.battingTeam && (
            <p className="text-muted">
              {draft.battingTeam} batting, {draft.playedOn}
            </p>
          )}
        </div>
        <button type="button" className={button.small} onClick={close}>
          Close innings
        </button>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section aria-label="Clock and keys" className="space-y-5">
          <div className="rounded-sm bg-stand p-5">
            <p className="text-sm">Replay time{running ? '' : ' (paused)'}</p>
            <p className="clock text-7xl leading-none font-semibold" data-testid="replay-time">
              {formatReplay(time)}
            </p>
            <p className="mt-3">
              {runningOver
                ? `Over ${runningOver.over}: ${formatClock(Math.max(0, time - runningOver.start))}`
                : overs.length === 0
                  ? 'Press Space when the first over starts'
                  : `Between overs. Next is over ${overs.length + 1}`}
              {runningDelay &&
                `. ${DELAY_LABEL[runningDelay.type]}: ${formatClock(Math.max(0, time - runningDelay.from))}`}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2" role="group" aria-label="Clock controls">
            <button type="button" className={button.small} onClick={togglePause}>
              {running ? 'Pause' : 'Run'} (P)
            </button>
            {[-5, -1, 1, 5].map((by) => (
              <button
                key={by}
                type="button"
                className={button.small}
                onClick={() => change({ clock: nudge(draft.clock, Date.now(), by) })}
              >
                {by > 0 ? `+${by}` : `−${-by}`} s
              </button>
            ))}
            <Field label="Replay speed">
              <select
                className={input}
                value={draft.clock.rate}
                onChange={(e) => {
                  change({ clock: setRate(draft.clock, Date.now(), Number(e.target.value)) })
                  panel.current?.focus({ preventScroll: true })
                }}
              >
                {[1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}x
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Set to">
              <TimeInput
                seconds={null}
                label="Set the clock to this replay time"
                onSet={(base) => {
                  const at = Date.now()
                  setNow(at)
                  change({ clock: setTime(draft.clock, at, base) })
                  panel.current?.focus({ preventScroll: true })
                }}
              />
            </Field>
          </div>

          {!focused && (
            <p className="rounded-sm border border-dashed border-floodlight p-3">
              Keys are off because another window is active. Click anywhere here to turn them on.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            {KEYS.map(([key, kind, label]) => {
              const ending = runningDelay?.type === kind
              return (
                <button
                  key={kind}
                  type="button"
                  className={`${button.key} ${ending ? 'bg-stand' : ''}`}
                  onClick={() => press(kind)}
                >
                  <span>{ending ? `${label}: play restarts` : label}</span>
                  <kbd className="rounded-sm border border-line px-2 font-sans text-sm">
                    {keyName(key)}
                  </kbd>
                </button>
              )
            })}
            <button type="button" className={`${button.key}`} onClick={undo}>
              <span>Undo</span>
              <kbd className="rounded-sm border border-line px-2 font-sans text-sm">Z</kbd>
            </button>
          </div>
          <p role="status" className="min-h-6">
            {message}
          </p>
        </section>

        <section aria-label="Overs" className="space-y-5">
          <Overs overs={overs} card={draft.card} onEdit={editEvent} />
          {warnings.length > 0 && (
            <div className="rounded-sm border border-floodlight p-4">
              <h3 className="text-xl">Worth checking</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {warnings.map((w, i) => (
                  <li key={i}>
                    {w.over !== null && `Over ${w.over}: `}
                    {w.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section aria-label="Save" className="space-y-3 border-t border-line pt-6">
        <div className="flex flex-wrap gap-3">
          {online && (
            <>
              <button
                type="button"
                className={button.main}
                disabled={saving || missing.length > 0}
                onClick={() => void save(false)}
              >
                Save draft
              </button>
              <button
                type="button"
                className={button.plain}
                disabled={saving || missing.length > 0 || runningOver !== null}
                onClick={() => void save(true)}
              >
                Save as finished
              </button>
            </>
          )}
          <button
            type="button"
            className={button.plain}
            disabled={!overs.some((o) => o.end !== null)}
            onClick={download}
          >
            Download CSV
          </button>
        </div>
        <p className="text-sm text-muted">
          {stored
            ? 'Every change is kept in this browser. '
            : 'This browser is refusing to store your work. Download the CSV before you leave. '}
          {online && missing.length > 0 && `To save to the database, add: ${missing.join(', ')}. `}
          {online &&
            missing.length === 0 &&
            unsaved &&
            'There are changes not in the database yet. '}
          {runningOver && `Over ${runningOver.over} is still running, so it is left out for now.`}
        </p>
      </section>

      <details open={!initial.title} className="border-t border-line pt-6">
        <summary className="cursor-pointer text-xl font-semibold">Match details</summary>
        <Details draft={draft} change={change} />
      </details>

      <details className="border-t border-line pt-6">
        <summary className="cursor-pointer text-xl font-semibold">
          Correct the log ({draft.events.length} {draft.events.length === 1 ? 'press' : 'presses'})
        </summary>
        <ol className="mt-4 divide-y divide-line border-y border-line">
          {[...draft.events]
            .sort((a, b) => b.at - a.at || b.id - a.id)
            .map((e) => {
              const label = reading.labels[e.id] ?? ''
              return (
                <li key={e.id} className="flex items-center gap-4 py-2">
                  <span className="w-28">
                    <TimeInput
                      key={e.at}
                      seconds={e.at}
                      label={`Time of ${label}`}
                      onSet={(at) => editEvent(e.id, { at })}
                    />
                  </span>
                  <span className="flex-1">{label}</span>
                  <button
                    type="button"
                    className={button.small}
                    aria-label={`Delete ${label} at ${formatReplay(e.at)}`}
                    onClick={() => change({ events: draft.events.filter((x) => x.id !== e.id) })}
                  >
                    Delete
                  </button>
                </li>
              )
            })}
        </ol>
      </details>
    </div>
  )
}

/** Accepts h:mm:ss. Used on Enter or when leaving the box; anything unreadable is put back. */
function TimeInput({
  seconds,
  label,
  onSet,
}: {
  seconds: number | null
  label: string
  onSet: (seconds: number) => void
}) {
  const shown = seconds === null ? '' : formatReplay(seconds)
  return (
    <input
      className={`${input} clock max-w-28`}
      defaultValue={shown}
      placeholder="h:mm:ss"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const value = parseReplay(e.currentTarget.value)
        e.currentTarget.value = shown
        if (value !== null && value !== seconds) onSet(value)
      }}
    />
  )
}

function Overs({
  overs,
  card,
  onEdit,
}: {
  overs: ReturnType<typeof loggedOvers>
  card: Draft['card']
  onEdit: (id: number, next: Partial<TagEvent>) => void
}) {
  if (overs.length === 0)
    return (
      <p className="text-muted">
        Overs appear here as you time them.
        {card.length > 0 && ` The scorecard has ${card.length}, with bowlers already filled in.`}
      </p>
    )
  return (
    <div className="max-h-[36rem] overflow-auto">
      <table className="w-full min-w-md text-left">
        <caption className="sr-only">Overs timed so far, newest first</caption>
        <thead className="sticky top-0 bg-night text-sm text-muted">
          <tr>
            {['Over', 'Time', 'Bowler', 'Type', 'Delays'].map((h) => (
              <th key={h} scope="col" className="py-2 pr-3 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...overs].reverse().map((o) => (
            <tr key={o.startId} className="border-t border-line">
              <th scope="row" className="clock pr-3 text-xl font-semibold">
                {o.over}
              </th>
              <td className="clock pr-3 text-xl">
                {o.end === null ? '…' : formatClock(o.end - o.start)}
              </td>
              <td className="py-1 pr-3">
                <input
                  className={input}
                  aria-label={`Bowler of over ${o.over}`}
                  maxLength={120}
                  value={o.bowler ?? card[o.over - 1]?.bowler ?? ''}
                  onChange={(e) => onEdit(o.startId, { bowler: e.target.value })}
                />
              </td>
              <td className="py-1 pr-3">
                <select
                  className={input}
                  aria-label={`Bowling type of over ${o.over}`}
                  value={o.type ?? ''}
                  onChange={(e) =>
                    onEdit(o.startId, {
                      type: e.target.value === '' ? undefined : (e.target.value as BowlerType),
                    })
                  }
                >
                  <option value="">Not set</option>
                  <option value="pace">Pace</option>
                  <option value="spin">Spin</option>
                </select>
              </td>
              <td className="py-1 text-sm">
                {o.delays.map((d) => DELAY_LABEL[d.type]).join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const TEXT_FIELDS = [
  ['title', 'Match'],
  ['venue', 'Ground'],
  ['battingTeam', 'Batting team'],
  ['bowlingTeam', 'Bowling team'],
] as const

function Details({ draft, change }: { draft: Draft; change: (next: Partial<Draft>) => void }) {
  const whole = (value: string, low: number, high: number) =>
    Math.min(high, Math.max(low, Math.round(Number(value) || 0)))
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {TEXT_FIELDS.map(([name, label]) => (
        <Field key={name} label={label}>
          <input
            className={input}
            maxLength={120}
            value={draft[name]}
            onChange={(e) => change({ [name]: e.target.value })}
          />
        </Field>
      ))}
      <Field label="Date">
        <input
          type="date"
          className={input}
          value={draft.playedOn}
          onChange={(e) => change({ playedOn: e.target.value })}
        />
      </Field>
      <Field label="Innings">
        <select
          className={input}
          value={draft.number}
          onChange={(e) => change({ number: e.target.value === '2' ? 2 : 1 })}
        >
          <option value={1}>1</option>
          <option value={2}>2</option>
        </select>
      </Field>
      <Field label="Overs scheduled">
        <input
          type="number"
          min={1}
          max={20}
          className={input}
          value={draft.scheduledOvers}
          onChange={(e) => change({ scheduledOvers: whole(e.target.value, 1, 20) })}
        />
      </Field>
      <Field label="Extra time from umpires (seconds)">
        <input
          type="number"
          min={0}
          max={3600}
          className={input}
          value={draft.allowanceSeconds}
          onChange={(e) => change({ allowanceSeconds: whole(e.target.value, 0, 3600) })}
        />
      </Field>
    </div>
  )
}
