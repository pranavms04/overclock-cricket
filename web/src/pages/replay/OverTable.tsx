import type { Innings } from '../../data/schemas'
import { formatClock } from '../../domain/clock'
import type { ReplayPoint } from '../../domain/replay'
import { percent } from '../decide/format'

interface OverTableProps {
  innings: Innings
  points: readonly ReplayPoint[]
  selected: number
}

/** The charts as a table, for reading exact values or using a screen reader. */
export function OverTable({ innings, points, selected }: OverTableProps) {
  const timed = points.some((p) => p.clock)
  const heads = ['Over', 'Bowler', 'Type', 'Runs', 'Wickets', 'Score', 'Win chance']
  if (timed) heads.push('Time taken', 'Against schedule', 'Penalty risk')
  return (
    <div
      className="mt-2 overflow-x-auto"
      role="region"
      aria-label={`Overs bowled by ${innings.bowling_team}`}
      tabIndex={0}
    >
      <table className="w-full min-w-xl text-left">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            {heads.map((h) => (
              <th key={h} scope="col" className="py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_.clock]:text-xl">
          {points.map(({ over, runs, wickets, clock }) => {
            const bowler = innings.bowlers.find((b) => b.id === over.bowler_id)
            return (
              <tr
                key={over.over}
                aria-current={over.over === selected || undefined}
                className="border-b border-line/60 aria-[current=true]:bg-stand"
              >
                <th scope="row" className="clock py-1.5 pr-4 font-semibold">
                  {over.over}
                </th>
                <td className="pr-4 whitespace-nowrap">{bowler?.name}</td>
                <td className="pr-4">{bowler?.type ?? 'not known'}</td>
                <td className="clock pr-4">{over.runs}</td>
                <td className="clock pr-4">{over.wickets}</td>
                <td className="clock pr-4">
                  {runs}/{wickets}
                </td>
                <td className="clock pr-4">{percent(over.win_probability.mid)}</td>
                {timed && (
                  <>
                    <td className="clock pr-4">{clock && formatClock(clock.taken)}</td>
                    <td className="clock pr-4 whitespace-nowrap">
                      {clock &&
                        `${formatClock(Math.abs(clock.behind))} ${clock.behind > 0 ? 'behind' : 'ahead'}`}
                    </td>
                    <td className="clock pr-4">
                      {over.penalty_risk && percent(over.penalty_risk.mid)}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
