/** A stopwatch that follows the replay. Plain data, so it survives a page reload. */
export interface ReplayClock {
  /** Replay seconds when it last started, stopped or was corrected. */
  base: number
  /** `Date.now()` at that moment, or null while paused. */
  since: number | null
  /** Playback speed of the replay. */
  rate: number
}

export const STOPPED: ReplayClock = { base: 0, since: null, rate: 1 }

export const readClock = ({ base, since, rate }: ReplayClock, now: number): number =>
  since === null ? base : base + Math.max(0, ((now - since) / 1000) * rate)

/** Changes something about the clock without making it jump. */
const from = (clock: ReplayClock, now: number, change: Partial<ReplayClock>): ReplayClock => ({
  ...clock,
  base: readClock(clock, now),
  since: clock.since === null ? null : now,
  ...change,
})

export const pause = (clock: ReplayClock, now: number) => from(clock, now, { since: null })
export const resume = (clock: ReplayClock, now: number) => from(clock, now, { since: now })
export const setRate = (clock: ReplayClock, now: number, rate: number) => from(clock, now, { rate })
export const setTime = (clock: ReplayClock, now: number, base: number) =>
  from(clock, now, { base: Math.max(0, base) })
export const nudge = (clock: ReplayClock, now: number, by: number) =>
  setTime(clock, now, readClock(clock, now) + by)

export function formatReplay(seconds: number): string {
  const whole = Math.floor(Math.max(0, seconds))
  const two = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(whole / 3600)}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`
}

/** Reads "1:02:03", "62:03" or "3723". Null if it is none of those. */
export function parseReplay(text: string): number | null {
  const parts = text.trim().split(':')
  if (parts.length > 3 || !parts.every((p) => /^\d{1,5}$/.test(p))) return null
  if (parts.slice(1).some((p) => p.length > 2 || Number(p) > 59)) return null
  const total = parts.reduce((sum, p) => sum * 60 + Number(p), 0)
  return total <= 24 * 3600 ? total : null
}
