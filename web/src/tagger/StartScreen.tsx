import { useQuery } from '@tanstack/react-query'
import { useDeferredValue, useState } from 'react'
import { api, type MatchChoice, type SavedInnings } from './api'
import { draftFromCard, draftFromSaved, emptyDraft, type Draft } from './draft'
import { button, Field, input } from './ui'

/** The real match behind a saved innings, if it is a real one. */
async function cardFor({ match }: SavedInnings) {
  const found = await api.findMatches(`${match.title} ${match.played_on}`)
  const same = found.find((m) => m.title === match.title && m.played_on === match.played_on)
  return same ? api.matchCard(same.id) : null
}

export function StartScreen({
  online,
  onStart,
}: {
  online: boolean
  onStart: (draft: Draft) => void
}) {
  const [text, setText] = useState('')
  const query = useDeferredValue(text.trim())
  const [problem, setProblem] = useState('')
  const matches = useQuery({
    queryKey: ['tagger', 'matches', query],
    queryFn: () => api.findMatches(query),
    enabled: online,
    placeholderData: (old) => old,
    retry: false,
  })
  const saved = useQuery({
    queryKey: ['tagger', 'saved'],
    queryFn: api.saved,
    enabled: online,
    retry: false,
  })

  const open = (draft: Promise<Draft>) => {
    draft.then(onStart, (error: unknown) =>
      setProblem(error instanceof Error ? error.message : 'That could not be opened'),
    )
  }
  const pick = (match: MatchChoice, number: 1 | 2) =>
    open(api.matchCard(match.id).then((card) => draftFromCard(card, number)))

  return (
    <div className="space-y-12">
      <p role="alert" className="empty:hidden">
        {problem}
      </p>
      {online && (
        <section aria-labelledby="pick" className="space-y-4">
          <h2 id="pick" className="text-3xl">
            Pick a real IPL match
          </h2>
          <Field label="Search by team, ground, year or date (like 2026-05-31)">
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className={`${input} max-w-md`}
            />
          </Field>
          {matches.isError && <p>The match list could not be loaded: {matches.error.message}.</p>}
          {matches.data?.length === 0 && (
            <p>
              {query
                ? 'No match has all of those words.'
                : 'The IPL matches have not been loaded into the database yet. The README says how.'}
            </p>
          )}
          <ul className="max-h-96 divide-y divide-line overflow-y-auto border-y border-line">
            {matches.data?.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="block font-semibold">{m.title}</span>
                  <span className="block text-sm text-muted">
                    {m.played_on}, {m.venue}
                  </span>
                </span>
                <span className="flex gap-2">
                  {([1, 2] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={button.small}
                      aria-label={`Tag innings ${n} of ${m.title}, ${m.played_on}`}
                      onClick={() => pick(m, n)}
                    >
                      Innings {n}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {saved.data && saved.data.length > 0 && (
        <section aria-labelledby="saved" className="space-y-4">
          <h2 id="saved" className="text-3xl">
            Open a saved innings
          </h2>
          <ul className="divide-y divide-line border-y border-line">
            {saved.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="block font-semibold">
                    {s.match.title}, innings {s.number}
                  </span>
                  <span className="block text-sm text-muted">
                    {s.match.played_on}. {s.overs.length} overs timed.{' '}
                    {s.complete ? 'Finished' : 'Draft'}
                  </span>
                </span>
                <button
                  type="button"
                  className={button.small}
                  aria-label={`Open ${s.match.title}, innings ${s.number}`}
                  onClick={() => open(cardFor(s).then((card) => draftFromSaved(s, card)))}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="hand" className="space-y-4">
        <h2 id="hand" className="text-3xl">
          {online ? 'Or type the details yourself' : 'Start timing'}
        </h2>
        <button type="button" className={button.plain} onClick={() => onStart(emptyDraft())}>
          Start with an empty innings
        </button>
      </section>
    </div>
  )
}
