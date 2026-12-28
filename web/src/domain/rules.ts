import { z } from 'zod'
import rawRules from '@config/rules.json'

const seconds = z.number().int().nonnegative()
const count = z.number().int().positive()

export const cutoffTestSchema = z.enum(['start_of_20th', 'end_of_20th'])

export const rulesSchema = z
  .strictObject({
    schema_version: z.literal(1),
    notice: z.string().min(1),
    innings: z.strictObject({
      scheduled_overs: count,
      play_seconds: seconds,
      timeout_seconds: seconds,
      seconds_per_over_lost: count,
    }),
    cutoff: z.strictObject({
      test: cutoffTestSchema,
      options: z.array(cutoffTestSchema).min(1),
    }),
    fielding: z.strictObject({
      powerplay_overs: count,
      max_outside_powerplay: count,
      max_outside_normal: count,
      max_outside_penalty: count,
    }),
    bowling: z.strictObject({
      max_overs_per_bowler: count,
      allow_consecutive_overs: z.boolean(),
    }),
  })
  .refine((r) => r.cutoff.options.includes(r.cutoff.test), {
    message: 'cutoff.test must be one of cutoff.options',
  })

export type Rules = z.infer<typeof rulesSchema>
export type CutoffTest = z.infer<typeof cutoffTestSchema>

/** League rules, parsed once at start-up so a bad config fails loudly. */
export const rules: Rules = rulesSchema.parse(rawRules)
