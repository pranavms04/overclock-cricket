import { useMemo, useState, type RefObject } from 'react'
import type { Scenario } from '../../data/schemas'
import { formatClock } from '../../domain/clock'
import { modelInnings } from '../../domain/forecast'
import { realResult, resultOf, type PlayedOver, type Result } from '../../domain/innings'
import { rules } from '../../domain/rules'
import { encodeGame, type Game } from '../../domain/shareLink'

const RESULT: Record<Result, string> = { won: 'Defended', lost: 'Chased down', tied: 'Tied' }

interface EndScreenProps {
  scenario: Scenario
  game: Game
  played: readonly PlayedOver[]
  headingRef: RefObject<HTMLHeadingElement | null>
  onUndo: () => void
  onRestart: () => void
  onNew: () => void
}

export const actionClass =
  'min-h-11 rounded-sm border border-line px-4 font-semibold hover:border-floodlight disabled:cursor-not-allowed disabled:text-muted disabled:hover:border-line'

/** Your innings beside the model's, over by over, with the same luck for both. */
export function EndScreen({
  scenario,
  game,
  played,
  headingRef,
  onUndo,
  onRestart,
  onNew,
}: EndScreenProps) {
  const [copied, setCopied] = useState(false)
  const model = useMemo(
    () =>
      modelInnings(
        scenario,
        game.picks.map((p) => p.dew),
        game.extraSeconds,
        game.seed,
        rules,
      ),
    [scenario, game],
  )
  const link = `${window.location.origin}${window.location.pathname}?${encodeGame(scenario.id, game)}`
  const name = (id: string) => scenario.bowlers.find((b) => b.id === id)?.name ?? id
  const summary = (overs: readonly PlayedOver[]) => {
    const last = overs[overs.length - 1]
    const result = last && resultOf(scenario, last.after)
    if (!result) return null
    return {
      result: RESULT[result],
      score: `${last.after.runs}/${last.after.wickets}`,
      penalty: overs.some((o) => o.penalised) ? 'Yes' : 'No',
    }
  }
  const real = realResult(scenario)
  const mine = summary(played)
  const theirs = summary(model)
  const same = played.filter((o, i) => model[i]?.bowlerId === o.bowlerId).length
  const rows = Array.from({ length: Math.max(played.length, model.length) }, (_, i) => i)
  const cell = (o: PlayedOver | undefined) =>
    o ? (
      <>
        <span className="font-semibold">{name(o.bowlerId)}</span>
        <span className="block text-sm text-muted">
          {o.runs} runs{o.wickets > 0 && `, ${o.wickets} wkt`}, {formatClock(o.seconds)}
        </span>
      </>
    ) : (
      <span className="text-sm text-muted">Innings over</span>
    )

  return (
    <div>
      <h2 ref={headingRef} tabIndex={-1} className="text-3xl outline-none">
        Your captaincy vs the model
      </h2>
      <p className="mt-2">
        You chose the same bowler as the model in {same} of {played.length} overs. Both innings got
        the same luck, but one innings is still mostly luck: it does not show who captained better.
      </p>
      <table className="mt-4 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-floodlight align-bottom">
            <td className="w-20" />
            <th scope="col" className="py-1.5 font-semibold">
              You
            </th>
            <th scope="col" className="py-1.5 font-semibold">
              Model
            </th>
          </tr>
        </thead>
        <tbody className="[&_td]:py-1.5 [&_td]:align-top [&_th]:py-1.5 [&_th]:pr-3 [&_th]:align-top [&_th]:font-normal [&_th]:text-muted [&_tr]:border-b [&_tr]:border-line">
          {(
            [
              ['Result', 'result'],
              ['Score', 'score'],
              ['Penalty', 'penalty'],
            ] as const
          ).map(([label, key]) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td className="font-semibold">{mine?.[key]}</td>
              <td className="font-semibold">{theirs?.[key]}</td>
            </tr>
          ))}
          {rows.map((i) => (
            <tr key={i}>
              <th scope="row">Over {scenario.state.overs_completed + 1 + i}</th>
              <td>{cell(played[i])}</td>
              <td>{cell(model[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {real && (
        <section className="mt-5">
          <h3 className="text-2xl">What really happened</h3>
          <p className="mt-1">
            {real}. {scenario.batting_team} finished on {scenario.real_score?.runs}/
            {scenario.real_score?.wickets}, chasing {scenario.state.target}.
          </p>
          <p className="mt-1 text-sm text-muted">
            Your innings began from the same score, but its runs, wickets and times are simulated.
          </p>
        </section>
      )}

      <label className="mt-5 block text-sm text-muted" htmlFor="share-link">
        Link to this innings
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="share-link"
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 rounded-sm border border-line bg-stand px-3 text-sm"
        />
        <button
          type="button"
          className={actionClass}
          onClick={() =>
            // Clipboard access can be refused; the link stays selectable either way.
            void navigator.clipboard?.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onNew}
          className="min-h-11 rounded-sm bg-floodlight px-4 font-semibold text-night"
        >
          Play with new luck
        </button>
        <button type="button" onClick={onRestart} className={actionClass}>
          Same luck again
        </button>
        <button type="button" onClick={onUndo} className={actionClass}>
          Undo last over
        </button>
      </div>
    </div>
  )
}
