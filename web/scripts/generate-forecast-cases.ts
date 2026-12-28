/** Writes situations and the website simulator's answers, for the Python copy to be tested against. */
import { readFileSync, writeFileSync } from 'node:fs'
import { scenarioSchema, type Scenario } from '../src/data/schemas'
import { forecast } from '../src/domain/forecast'
import { openingState } from '../src/domain/innings'
import { rules, type Rules } from '../src/domain/rules'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const base = scenarioSchema.parse(JSON.parse(read('../public/data/scenarios/sample-chase.json')))

const change = (
  state: Partial<Scenario['state']>,
  bowled?: number[],
  model: Partial<Scenario['model']> = {},
): Scenario => ({
  ...base,
  state: { ...base.state, ...state },
  model: { ...base.model, ...model },
  bowlers: base.bowlers.map((b, i) => ({ ...b, overs_bowled: bowled?.[i] ?? b.overs_bowled })),
})

const cases: [string, Scenario, Rules['cutoff']['test']][] = [
  ['opening', base, 'start_of_20th'],
  ['end of 20th rule', base, 'end_of_20th'],
  ['wet and late', change({ dew: 0.9, elapsed_seconds: 3700 }), 'start_of_20th'],
  ['nine down', change({ wickets: 9, runs: 130 }), 'start_of_20th'],
  ['extra time', change({ allowance_seconds: 240, last_bowler_id: null }), 'start_of_20th'],
  [
    'five left, time-out taken',
    change(
      { overs_completed: 15, runs: 120, elapsed_seconds: 4350, timeout_seconds_taken: 300 },
      [3, 3, 3, 3, 2, 1],
    ),
    'start_of_20th',
  ],
  [
    'last over, already late',
    change(
      { overs_completed: 19, runs: 158, elapsed_seconds: 5420, last_bowler_id: 'ives' },
      [4, 3, 3, 4, 3, 2],
    ),
    'start_of_20th',
  ],
  [
    'shortened innings',
    change({ scheduled_overs: 16, target: 140, elapsed_seconds: 3300 }, undefined, {
      timeout_after_over: 13,
      uncertainty: { seconds: 0, runs: 0 },
    }),
    'start_of_20th',
  ],
]

const out = cases.map(([name, scenario, test]) => ({
  name,
  cutoff_test: test,
  scenario,
  options: forecast(scenario, openingState(scenario), scenario.state.dew, 0, {
    ...rules,
    cutoff: { ...rules.cutoff, test },
  }),
}))
writeFileSync(
  new URL('../../api/tests/fixtures/forecast.json', import.meta.url),
  `${JSON.stringify(out, null, 1)}\n`,
)
