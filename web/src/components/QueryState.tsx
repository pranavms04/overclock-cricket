interface QueryStateProps {
  what: string
  error: Error | null
  onRetry: () => void
}

export function QueryState({ what, error, onRetry }: QueryStateProps) {
  // Tall while loading, so that nothing below is seen to jump when the content arrives.
  if (!error)
    return (
      <p role="status" className="min-h-dvh">
        Loading {what}…
      </p>
    )
  return (
    <div role="alert">
      <p>We could not load {what}. Check your connection, then try again.</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 min-h-11 rounded-sm border border-floodlight px-4 font-medium hover:bg-stand"
      >
        Try again
      </button>
    </div>
  )
}
