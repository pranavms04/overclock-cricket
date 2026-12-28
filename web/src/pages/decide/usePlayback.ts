import { useEffect, useRef, useState, type RefObject } from 'react'
import { timeline } from '../../three/delivery'
import type { Bowling } from '../../three/pose'

/** Scene seconds kept either side of each ball. Only the first ball shows a longer run-up. */
const FIRST_LEAD = 2.3
const LEAD = 0.9
const FOLLOW = 0.95

export interface Playback {
  /** Scene time for the 3D players, or null between overs. */
  timeRef: RefObject<number | null>
  /** Ball being bowled, from 0. */
  ball: number
  /** Balls whose result is known. */
  landed: number
}

/**
 * Plays one over as short clips, one a ball. It runs on its own clock rather than the 3D renderer's,
 * so the 2D plan and browsers without WebGL get exactly the same over.
 */
export function usePlayback(
  playing: boolean,
  kind: Bowling,
  speed: number,
  onDone: () => void,
  /** More than six when wides or no-balls were bowled. */
  balls = 6,
): Playback {
  const timeRef = useRef<number | null>(null)
  const latest = useRef({ speed, onDone })
  const [progress, setProgress] = useState({ ball: 0, landed: 0 })

  useEffect(() => {
    latest.current = { speed, onDone }
  }, [speed, onDone])

  useEffect(() => {
    if (!playing) return
    const { release, contact } = timeline(kind)
    let ball = 0
    let time = release - FIRST_LEAD
    let previous: number | null = null
    let frame = requestAnimationFrame(function step(now) {
      // Slow devices skip frames and stay on time. The limit stops a jump after a hidden tab.
      const passed = previous === null ? 0 : Math.min(0.3, (now - previous) / 1000)
      previous = now
      time += passed * latest.current.speed
      if (time > contact + FOLLOW) {
        ball++
        if (ball === balls) {
          latest.current.onDone()
          return
        }
        time = release - LEAD
      }
      timeRef.current = time
      const landed = time >= contact ? ball + 1 : ball
      setProgress((p) => (p.ball === ball && p.landed === landed ? p : { ball, landed }))
      frame = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(frame)
      timeRef.current = null
      setProgress({ ball: 0, landed: 0 })
    }
  }, [playing, kind, balls])

  return { timeRef, ...progress }
}
