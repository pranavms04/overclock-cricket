import type { RefObject } from 'react'
import { ViewButton } from '../../components/Scene'
import type { BallResult, PlayedOver, ScenarioBowler } from '../../domain/innings'

interface OverInPlayProps {
  over: PlayedOver
  bowler: ScenarioBowler
  balls: readonly BallResult[]
  landed: number
  speed: number
  onSpeed: (speed: number) => void
  onSkip: () => void
  headingRef: RefObject<HTMLHeadingElement | null>
}

/** The over as it happens, for people who cannot see the 3D as much as those who can. */
export function OverInPlay({
  over,
  bowler,
  balls,
  landed,
  speed,
  onSpeed,
  onSkip,
  headingRef,
}: OverInPlayProps) {
  return (
    <div>
      <h2 ref={headingRef} tabIndex={-1} className="text-3xl outline-none">
        Over {over.over}: {bowler.name} bowling
      </h2>
      <ol className="mt-5 grid grid-cols-6 gap-1.5" aria-label="Balls in this over">
        {balls.map((ball, i) => (
          <li
            key={i}
            className={`clock flex h-14 items-center justify-center rounded-sm border text-2xl font-semibold ${
              i < landed ? 'border-floodlight' : 'border-line'
            } ${i < landed && ball.wicket ? 'bg-floodlight text-night' : ''}`}
          >
            {i < landed ? (
              ball.wicket ? (
                <abbr title="Wicket" className="no-underline">
                  W
                </abbr>
              ) : (
                ball.runs
              )
            ) : (
              <span className="sr-only">Not bowled yet</span>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-muted">
        Runs from each ball; W is a wicket. The clips are shortened, the clock is not.
      </p>
      <div role="group" aria-label="Speed" className="mt-5 flex gap-1.5">
        <ViewButton on={speed === 1} onClick={() => onSpeed(1)}>
          1x
        </ViewButton>
        <ViewButton on={speed === 2} onClick={() => onSpeed(2)}>
          2x
        </ViewButton>
        <button
          type="button"
          onClick={onSkip}
          className="min-h-9 rounded-sm border border-line px-2.5 text-sm font-medium hover:border-floodlight"
        >
          Skip to result
        </button>
      </div>
    </div>
  )
}
