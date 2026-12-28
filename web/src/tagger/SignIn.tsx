import { useState, type FormEvent } from 'react'
import { api, ApiError } from './api'
import { button, Field, input } from './ui'

export function SignIn({ onDone }: { onDone: () => void }) {
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const password = new FormData(e.currentTarget).get('password')
    if (typeof password !== 'string') return
    setBusy(true)
    api
      .signIn(password)
      .then(onDone, (error: unknown) =>
        setProblem(error instanceof ApiError ? error.message : 'Something went wrong'),
      )
      .finally(() => setBusy(false))
  }

  return (
    <form onSubmit={submit} className="max-w-sm space-y-4">
      <h2 className="text-3xl">Sign in</h2>
      {/* Lets a password manager file the password under a name. */}
      <input type="text" name="username" value="tagger" autoComplete="username" readOnly hidden />
      <Field label="Password">
        <input
          type="password"
          name="password"
          required
          maxLength={200}
          autoComplete="current-password"
          className={input}
        />
      </Field>
      <p role="alert" className="min-h-6">
        {problem}
      </p>
      <button type="submit" disabled={busy} className={button.main}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}
