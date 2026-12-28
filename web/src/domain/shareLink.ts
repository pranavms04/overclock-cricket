import type { Scenario } from '../data/schemas'
import { playInnings, type Pick } from './innings'
import type { Rules } from './rules'

export interface Game {
  /** Decides the luck, so the same picks always give the same innings. */
  seed: number
  /** Extra time granted by the umpires, on top of the scenario's own allowance. */
  extraSeconds: number
  picks: Pick[]
}

export const MAX_SEED = 1_000_000
export const MAX_EXTRA_SECONDS = 600

/** `?m=sample-chase&s=7&x=60&o=ives.40_adeni.60`: situation, seed, extra seconds, then overs. */
export function encodeGame(scenarioId: string, { seed, extraSeconds, picks }: Game): string {
  const query = new URLSearchParams({ m: scenarioId, s: String(seed) })
  if (extraSeconds > 0) query.set('x', String(extraSeconds))
  if (picks.length > 0)
    query.set('o', picks.map((p) => `${p.bowlerId}.${Math.round(p.dew * 100)}`).join('_'))
  return query.toString()
}

const whole = (text: string | null, max: number): number | null =>
  text !== null && /^\d{1,7}$/.test(text) && Number(text) <= max ? Number(text) : null

/** Links can be edited or go stale, so anything that is not a legal innings returns null. */
export function decodeGame(query: URLSearchParams, scenario: Scenario, rules: Rules): Game | null {
  const seed = whole(query.get('s'), MAX_SEED)
  const extraSeconds = whole(query.get('x') ?? '0', MAX_EXTRA_SECONDS)
  if (seed === null || extraSeconds === null) return null
  const picks: Pick[] = []
  for (const part of query.get('o')?.split('_') ?? []) {
    const [bowlerId = '', dewText = ''] = part.split('.')
    const dew = whole(dewText, 100)
    if (dew === null) return null
    picks.push({ bowlerId, dew: dew / 100 })
  }
  try {
    playInnings(scenario, picks, extraSeconds, seed, rules)
  } catch {
    return null
  }
  return { seed, extraSeconds, picks }
}
