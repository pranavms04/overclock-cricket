import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Page } from '../components/Page'
import { API_URL, api, ApiError } from '../tagger/api'
import { keepDraft, loadDraft, type Draft } from '../tagger/draft'
import { SignIn } from '../tagger/SignIn'
import { StartScreen } from '../tagger/StartScreen'
import { button } from '../tagger/ui'
import { Workspace } from '../tagger/Workspace'

export default function Tagger() {
  const session = useQuery({
    queryKey: ['tagger-session'],
    queryFn: () => api.session().then(() => true),
    enabled: API_URL !== undefined,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const client = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(loadDraft)
  const [alone, setAlone] = useState(false)

  const signedIn = session.isSuccess
  const signedOut = session.error instanceof ApiError && session.error.status === 401
  const signOut = () => {
    void api.signOut().finally(() => {
      client.removeQueries({ queryKey: ['tagger'] })
      void session.refetch()
    })
  }

  let content
  if (session.isLoading) content = <p>Checking whether you are signed in…</p>
  else if (signedIn || alone)
    content = draft ? (
      <Workspace
        key={draft.savedId ?? 'new'}
        initial={draft}
        online={signedIn}
        onSignedOut={() => void session.refetch()}
        onClose={() => {
          keepDraft(null)
          setDraft(null)
        }}
      />
    ) : (
      <StartScreen online={signedIn} onStart={setDraft} />
    )
  else if (signedOut) content = <SignIn onDone={() => void session.refetch()} />
  else
    content = (
      <div className="max-w-prose space-y-5">
        <p className="text-lg">
          {API_URL
            ? 'The database is not answering, so nothing can be saved to it right now.'
            : 'This copy of the site has no database, so nothing can be saved to it.'}
        </p>
        <p>
          You can still time an innings. It is kept in this browser and can be downloaded as a CSV
          file.
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={button.main} onClick={() => setAlone(true)}>
            Work without the database
          </button>
          {API_URL && (
            <button type="button" className={button.plain} onClick={() => void session.refetch()}>
              Try again
            </button>
          )}
        </div>
      </div>
    )

  return (
    <Page title="Tagger">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-prose">
          Time each over while a replay plays in another window. Only the times are saved. No video
          is uploaded or stored.
        </p>
        {signedIn && (
          <button type="button" className={button.small} onClick={signOut}>
            Sign out
          </button>
        )}
      </div>
      {content}
    </Page>
  )
}
