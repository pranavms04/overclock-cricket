import { Link } from 'react-router'
import { Page } from '../components/Page'

export default function NotFound() {
  return (
    <Page title="Page not found">
      <p className="text-lg">
        Nothing lives at this address.{' '}
        <Link className="underline" to="/">
          Go to the start
        </Link>
      </p>
    </Page>
  )
}
