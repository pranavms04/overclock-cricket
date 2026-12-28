import { z } from 'zod'

/** Mirrored by api/overclock/schemas.py. Both test suites validate the same files. */

const id = z.string().regex(/^[a-z0-9-]+$/)
const text = z.string().min(1)
const wholeNonNegative = z.number().int().nonnegative()
const probability = z.number().min(0).max(1)

export const bowlerTypeSchema = z.enum(['pace', 'spin'])
export const delayTypeSchema = z.enum(['wicket', 'review', 'timeout', 'injury', 'other'])

/** Every estimate carries a range; single numbers are never shown alone. */
export const probabilityRangeSchema = z
  .strictObject({ low: probability, mid: probability, high: probability })
  .refine((r) => r.low <= r.mid && r.mid <= r.high, { message: 'range must be low <= mid <= high' })

export const delaySchema = z.strictObject({
  type: delayTypeSchema,
  seconds: z.number().int().positive(),
})

export const ballSchema = z.strictObject({ runs: wholeNonNegative, wicket: z.boolean() })

export const overSchema = z
  .strictObject({
    over: z.number().int().min(1).max(20),
    bowler_id: id,
    /** null when nobody has timed the innings. Never filled with a guess for a real match. */
    start_seconds: wholeNonNegative.nullable(),
    end_seconds: wholeNonNegative.nullable(),
    runs: wholeNonNegative,
    wickets: z.number().int().min(0).max(10),
    delays: z.array(delaySchema),
    /** As bowled, wides and no-balls included. */
    balls: z.array(ballSchema).nullish(),
    penalty_risk: probabilityRangeSchema.nullable(),
    /** Win probability of the bowling side, once the over is done. */
    win_probability: probabilityRangeSchema,
  })
  .refine(({ start_seconds: a, end_seconds: b }) => (a === null || b === null ? a === b : b > a), {
    message: 'an over must end after it starts, or have no times at all',
  })

/** A null type means we do not know whether they bowl pace or spin. */
export const bowlerSchema = z.strictObject({ id, name: text, type: bowlerTypeSchema.nullable() })

export const inningsSchema = z
  .strictObject({
    number: z.union([z.literal(1), z.literal(2)]),
    batting_team: text,
    bowling_team: text,
    scheduled_overs: z.number().int().min(1).max(20),
    /** Extra time granted by the umpires. */
    allowance_seconds: wholeNonNegative,
    target: z.number().int().positive().nullable(),
    bowlers: z.array(bowlerSchema).min(1),
    overs: z.array(overSchema).min(1),
  })
  .superRefine((innings, ctx) => {
    const known = new Set(innings.bowlers.map((b) => b.id))
    innings.overs.forEach((o, i) => {
      if (o.over !== i + 1) ctx.addIssue({ code: 'custom', message: `over ${o.over} out of order` })
      if (!known.has(o.bowler_id))
        ctx.addIssue({ code: 'custom', message: `unknown bowler ${o.bowler_id}` })
      const previous = innings.overs[i - 1]
      if ((o.start_seconds === null) !== (innings.overs[0]?.start_seconds === null))
        ctx.addIssue({ code: 'custom', message: 'time every over of an innings or none' })
      if (previous && (o.start_seconds ?? 0) < (previous.end_seconds ?? 0))
        ctx.addIssue({ code: 'custom', message: `over ${o.over} overlaps the one before` })
    })
    if (innings.overs.length > innings.scheduled_overs)
      ctx.addIssue({ code: 'custom', message: 'more overs than scheduled' })
  })

const envelope = { schema_version: z.literal(1), is_sample: z.boolean() }

export const matchSchema = z.strictObject({
  ...envelope,
  id,
  title: text,
  venue: text,
  innings: z.array(inningsSchema).min(1).max(2),
})

const normal = z.strictObject({ mean: z.number().positive(), sd: z.number().positive() })

export const scenarioBowlerSchema = z.strictObject({
  id,
  name: text,
  type: bowlerTypeSchema,
  overs_bowled: z.number().int().min(0).max(4),
  seconds: normal,
  runs: normal,
  /** Average wickets per over. */
  wickets: z.number().positive(),
  /** Extra runs per over in full dew compared with a dry ball. */
  dew_runs: z.number().nonnegative(),
  /** Extra runs per over near the end. Below 0 for bowlers who do better late on. */
  death_runs: z.number(),
})

/** Settings the simulator needs beyond each bowler's own rates. */
export const scenarioModelSchema = z.strictObject({
  seconds_per_wicket: wholeNonNegative,
  /** Runs an over drops by for each wicket that falls from here. */
  runs_lost_per_wicket: z.number().nonnegative(),
  /** Overs from this one on cost each bowler's `death_runs` more. */
  death_from_over: z.number().int().min(1).max(20),
  /** Dew builds through the evening by this much an over. */
  dew_rise_per_over: probability,
  /** Extra runs in a final over defended with one fewer boundary fielder. */
  penalty_runs: z.number().nonnegative(),
  timeout_after_over: z.number().int().min(1).max(20),
  /** How far each bowler's true average may sit from the one given (one standard deviation). */
  uncertainty: z.strictObject({
    seconds: z.number().nonnegative(),
    runs: z.number().nonnegative(),
  }),
})

export const scenarioSchema = z.strictObject({
  ...envelope,
  /** Which parts are invented when `is_sample` is true. Missing means all of it. */
  invented: z.array(z.enum(['over_times', 'penalty_cost'])).optional(),
  id,
  title: text,
  batting_team: text,
  bowling_team: text,
  /** Where the chase really ended. Missing for invented situations. */
  real_score: z
    .strictObject({ runs: wholeNonNegative, wickets: z.number().int().min(0).max(10) })
    .optional(),
  state: z.strictObject({
    scheduled_overs: z.number().int().min(1).max(20),
    overs_completed: wholeNonNegative,
    runs: wholeNonNegative,
    wickets: z.number().int().min(0).max(10),
    /** Captaincy scenarios are always run chases, so there is a win to aim for. */
    target: z.number().int().positive(),
    elapsed_seconds: wholeNonNegative,
    timeout_seconds_taken: wholeNonNegative,
    allowance_seconds: wholeNonNegative,
    last_bowler_id: id.nullable(),
    /** 0 is dry, 1 is heavy dew. A weather-based proxy, never a measurement. */
    dew: probability,
  }),
  model: scenarioModelSchema,
  bowlers: z.array(scenarioBowlerSchema).min(2),
})

/** The few timings the story quotes, so none of them is typed into the page. */
export const storySchema = z.strictObject({
  ...envelope,
  over_seconds: z.strictObject({
    pace: z.number().int().positive(),
    spin: z.number().int().positive(),
  }),
  /** Seconds one over loses to each cause. */
  lost_seconds: z.strictObject({
    walk_back: wholeNonNegative,
    field_change: wholeNonNegative,
    review: wholeNonNegative,
  }),
})

export const manifestSchema = z.strictObject({
  ...envelope,
  matches: z.array(z.strictObject({ id, title: text })),
  scenarios: z.array(z.strictObject({ id, title: text })),
})

/** Percentage by which a model's error is lower than the baseline's, with a 95% range. */
const gain = z.strictObject({ low: z.number(), mid: z.number(), high: z.number() })
const calibrationSchema = z.array(
  z.strictObject({
    predicted: probability,
    actual: probability,
    count: z.number().int().positive(),
  }),
)
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

/** How each model did on matches it had not seen. Written by ml/overclock_ml/export.py. */
export const resultsSchema = z.strictObject({
  ...envelope,
  first_date: isoDate,
  last_date: isoDate,
  matches: z.number().int().positive(),
  overs: z.number().int().positive(),
  first_test_season: z.number().int().positive(),
  scores: z.array(
    z.strictObject({
      question: z.enum(['runs', 'wickets', 'first_innings', 'chase']),
      split: z.enum(['season', 'match']),
      model: z.enum(['simple_average', 'recent_average', 'linear', 'logistic', 'lightgbm']),
      rows: z.number().int().positive(),
      matches: z.number().int().positive(),
      error: z.number().positive(),
      /** null for the baseline itself */
      gain: gain.nullable(),
    }),
  ),
  chase_calibration: calibrationSchema,
  simulator: z.strictObject({
    matches: z.number().int().positive(),
    error: z.number().positive(),
    baseline_error: z.number().positive(),
    calibration: calibrationSchema,
  }),
  /** Extra runs an over of spin costs in full dew, compared with pace. */
  dew: z.strictObject({
    runs: gain,
    overs: z.number().int().positive(),
    matches: z.number().int().positive(),
  }),
  over_times: z.strictObject({
    innings: wholeNonNegative,
    innings_needed: z.number().int().positive(),
    model: z.enum(['simple_average', 'ridge', 'lightgbm']).nullable(),
    error_seconds: z.number().positive().nullable(),
    baseline_error_seconds: z.number().positive().nullable(),
  }),
})

const count = z.number().int().positive()
const meanRange = z.strictObject({
  mean: z.number().positive(),
  low: z.number(),
  high: z.number(),
  overs: count,
})
const timeGroup = z.array(meanRange.extend({ label: text }))

/** Seconds per over without time-outs. Low and high hold the middle 80% of overs. */
const timeGroupsSchema = z.strictObject({
  innings: count,
  overs: count,
  type: timeGroup,
  phase: timeGroup,
  wickets: timeGroup,
  reviews: timeGroup,
})
export const sampleTimesSchema = z.strictObject({ ...envelope, times: timeGroupsSchema })

/** Real matches only. Low and high are the 95% range of each average. */
export const insightsSchema = z.strictObject({
  ...envelope,
  first_season: count,
  last_season: count,
  matches: count,
  overs: count,
  night_matches: count,
  by_over: z.array(
    z.strictObject({
      over: z.number().int().min(1).max(20),
      /** null when too few overs were bowled to say anything */
      pace: meanRange.nullable(),
      spin: meanRange.nullable(),
      spin_share: probability,
    }),
  ),
  by_dew: z.array(z.strictObject({ label: text, pace: meanRange, spin: meanRange })),
  by_season: z.array(z.strictObject({ season: count, runs: meanRange })),
  /** null until enough innings are timed */
  times: timeGroupsSchema.nullable(),
})

export type MeanRange = z.infer<typeof meanRange>
export type TimeGroups = z.infer<typeof timeGroupsSchema>
export type Insights = z.infer<typeof insightsSchema>
export type BowlerType = z.infer<typeof bowlerTypeSchema>
export type DelayType = z.infer<typeof delayTypeSchema>
export type ProbabilityRange = z.infer<typeof probabilityRangeSchema>
export type Over = z.infer<typeof overSchema>
export type Innings = z.infer<typeof inningsSchema>
export type Match = z.infer<typeof matchSchema>
export type Scenario = z.infer<typeof scenarioSchema>
export type StoryData = z.infer<typeof storySchema>
export type Results = z.infer<typeof resultsSchema>
export type Manifest = z.infer<typeof manifestSchema>
