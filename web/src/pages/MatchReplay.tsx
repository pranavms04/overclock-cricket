import { Link, useParams } from 'react-router'
import { Page } from '../components/Page'
import { QueryState } from '../components/QueryState'
import { NotFoundError, useMatch } from '../data/queries'
import { Replay } from './replay/Replay'

export default function MatchReplay() {
  const { id = '' } = useParams()
  const { data, error, refetch } = useMatch(id)

  if (error instanceof NotFoundError)
    return (
      <Page title="Match not found">
        <p>
          There is no match with this address.{' '}
          <Link className="underline" to="/match">
            See all matches
          </Link>
        </p>
      </Page>
    )
  if (!data)
    return (
      <Page title="Match replay">
        <QueryState what="this match" error={error} onRetry={() => void refetch()} />
      </Page>
    )
  return <Replay key={id} match={data} />
}
