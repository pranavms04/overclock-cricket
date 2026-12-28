import { z } from 'zod'

/** Mirrors the tagging types in api/overclock/schemas.py. */
export const DELAY_TYPES = ['wicket', 'review', 'timeout', 'injury', 'other'] as const
export type DelayType = (typeof DELAY_TYPES)[number]
const bowlerType = z.enum(['pace', 'spin'])
export type BowlerType = z.infer<typeof bowlerType>

const whole = z.number().int().nonnegative()
const matchDetails = z.object({ title: z.string(), venue: z.string(), played_on: z.string() })

const taggedOver = z.object({
  over: whole,
  bowler: z.string().nullable(),
  bowler_type: bowlerType.nullable(),
  start_seconds: whole,
  end_seconds: whole,
  wickets: whole,
  delays: z.array(z.object({ type: z.enum(DELAY_TYPES), start_seconds: whole, seconds: whole })),
})
export type TaggedOver = z.infer<typeof taggedOver>

const taggedInnings = z.object({
  match: matchDetails,
  number: z.union([z.literal(1), z.literal(2)]),
  batting_team: z.string(),
  bowling_team: z.string(),
  scheduled_overs: whole,
  allowance_seconds: whole,
  replay_start_seconds: whole,
  complete: z.boolean(),
  overs: z.array(taggedOver),
})
export type TaggedInnings = z.infer<typeof taggedInnings>

const savedInnings = taggedInnings.extend({ id: whole })
export type SavedInnings = z.infer<typeof savedInnings>

const matchChoice = matchDetails.extend({ id: whole, season: z.string().nullable() })
export type MatchChoice = z.infer<typeof matchChoice>

const matchCard = matchChoice.extend({
  bowler_types: z.record(z.string(), bowlerType),
  innings: z.array(
    z.object({
      number: whole,
      batting_team: z.string(),
      bowling_team: z.string(),
      target_overs: whole.nullable(),
      overs: z.array(z.object({ over: whole, bowler: z.string(), wickets: whole })),
    }),
  ),
})
export type MatchCard = z.infer<typeof matchCard>

/** Unset on a public build with no API; the tagger then says so instead of calling anything. */
export const API_URL: string | undefined =
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8000' : undefined)

/** `status` 0 means the API could not be reached at all. */
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const problemSchema = z.object({
  detail: z.union([z.string(), z.array(z.object({ problem: z.string() }))]),
})

async function call<T>(
  path: string,
  schema: z.ZodType<T>,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
  body?: unknown,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_URL ?? ''}${path}`, {
      method,
      credentials: 'include',
      signal: AbortSignal.timeout(15_000),
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
  } catch {
    throw new ApiError(0, 'The API is not answering')
  }
  const data: unknown =
    response.status === 204 ? undefined : await response.json().catch(() => null)
  if (!response.ok) {
    const problem = problemSchema.safeParse(data)
    const detail = problem.success ? problem.data.detail : `Error ${response.status}`
    throw new ApiError(
      response.status,
      typeof detail === 'string' ? detail : detail.map((d) => d.problem).join('. '),
    )
  }
  return schema.parse(data)
}

const nothing = z.undefined()

export const api = {
  session: () => call('/session', nothing),
  signIn: (password: string) => call('/session', nothing, 'POST', { password }),
  signOut: () => call('/session/end', nothing, 'POST'),
  findMatches: (q: string) =>
    call(`/tagger/matches?${new URLSearchParams({ q }).toString()}`, z.array(matchChoice)),
  matchCard: (id: number) => call(`/tagger/matches/${id}`, matchCard),
  saved: () => call('/tagger/innings', z.array(savedInnings)),
  save: (innings: TaggedInnings, id: number | null) =>
    id === null
      ? call('/tagger/innings', savedInnings, 'POST', innings)
      : call(`/tagger/innings/${id}`, savedInnings, 'PUT', innings),
}
