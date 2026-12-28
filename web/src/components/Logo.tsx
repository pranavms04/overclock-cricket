import { RingArc } from './RingArc'

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="-16 -16 32 32" className="size-7" aria-hidden="true">
        <RingArc radius={12} width={3.4} remaining={0.72} status="safe" />
      </svg>
      <span className="font-display text-2xl leading-none font-semibold">OverClock</span>
    </span>
  )
}
