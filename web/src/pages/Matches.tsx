import { Link } from 'react-router'
import { Page } from '../components/Page'
import { QueryState } from '../components/QueryState'
import { SampleBadge } from '../components/SampleBadge'
import { useManifest } from '../data/queries'
import type { Manifest } from '../data/schemas'

export default function Matches() {
  const { data, error, refetch } = useManifest()
  return (
    <Page
      title="Match replay"
      photo={{
        file: 'ground-dusk.webp',
        alt: 'A large cricket stadium at dusk with two floodlight towers lit.',
      }}
    >
      {data ? (
        <>
          <p className="max-w-prose text-lg">
            Step through an innings over by over. Real matches have real scores and balls, but no
            clock yet: nobody publishes over times. The invented matches show what the clock adds.
          </p>
          <h2 className="mt-8 text-3xl">Real matches</h2>
          <List matches={data.matches.filter((m) => !m.id.startsWith('sample'))} />
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <h2 className="text-3xl">Invented matches</h2>
            <SampleBadge isSample />
          </div>
          <List matches={data.matches.filter((m) => m.id.startsWith('sample'))} />
        </>
      ) : (
        <QueryState what="the match list" error={error} onRetry={() => void refetch()} />
      )}
    </Page>
  )
}

function List({ matches }: { matches: Manifest['matches'] }) {
  return (
    <ul className="mt-3 divide-y divide-line border-y border-line">
      {matches.map((m) => (
        <li key={m.id}>
          <Link
            to={`/match/${m.id}`}
            className="flex min-h-14 items-center text-lg underline-offset-4 hover:underline"
          >
            {m.title}
          </Link>
        </li>
      ))}
    </ul>
  )
}
