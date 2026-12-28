import type { ReactNode } from 'react'

const base =
  'inline-flex items-center justify-center rounded-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50'
export const button = {
  main: `${base} min-h-12 bg-floodlight px-5 text-night hover:bg-white`,
  plain: `${base} min-h-12 border border-floodlight px-5 hover:bg-stand`,
  key: `${base} min-h-12 justify-between! gap-3 border border-floodlight px-4 hover:bg-stand`,
  small: `${base} min-h-11 border border-line px-3 text-sm hover:border-floodlight`,
}
export const input =
  'min-h-11 w-full rounded-sm border border-muted bg-night px-3 text-floodlight placeholder:text-muted'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-sm">{label}</span>
      {children}
    </label>
  )
}
