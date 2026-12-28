/** Shown beside any figure from a file with is_sample: true. `only` names the invented part. */
export function SampleBadge({ isSample, only }: { isSample: boolean; only?: string }) {
  if (!isSample) return null
  return (
    <span
      title="Generated numbers for building the site. Not real match results."
      className="inline-block self-start rounded-sm border border-dashed border-floodlight px-2 py-0.5 text-sm font-medium whitespace-nowrap"
    >
      Sample data{only && `: ${only}`}
    </span>
  )
}
