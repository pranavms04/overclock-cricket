import { describe, expect, it } from 'vitest'
import { timeline } from '../three/delivery'
import { directionAt, SCENES, sceneStarts, SCREENS, sameView } from './direct'

const numbers = { paceSeconds: 258, spinSeconds: 212 }
const at = (playhead: number, still = false) => directionAt(playhead, numbers, still)

describe('story direction', () => {
  it('depends only on the scroll position, so it plays the same both ways', () => {
    const heads = Array.from({ length: 701 }, (_, i) => i / 100)
    const down = heads.map((h) => at(h))
    const up = [...heads].reverse().map((h) => at(h))
    expect(up.reverse()).toEqual(down)
  })

  it('keeps every value in range and never skips a scene', () => {
    let last = 0
    for (let h = -0.5; h < 7.5; h += 0.005) {
      const { view, frame } = at(h)
      expect(view.scene - last).toBeLessThanOrEqual(1)
      last = view.scene
      for (const x of [view.remaining, view.dew, frame.shift, frame.inside, frame.signal])
        expect(x >= 0 && x <= 1).toBe(true)
      if (frame.time !== null)
        expect(frame.time).toBeLessThanOrEqual(timeline(view.kind).end + 1e-9)
    }
    expect(last).toBe(SCENES - 1)
  })

  it('turns red only in the penalty scene, and only once time has run out', () => {
    for (let h = 0; h <= 7; h += 0.01) {
      const { view } = at(h)
      expect(view.status === 'late').toBe(view.penalised)
      if (view.penalised) expect([view.scene, view.remaining]).toEqual([2, 0])
    }
    expect(at(2.95).view.penalised).toBe(true)
  })

  it('stops each stopwatch at that bowler’s own time, spin first', () => {
    const end = at(3.99).view
    expect([end.paceClock, end.spinClock]).toEqual([258, 212])
    const mid = at(3 + 0.04 + 0.86 * 0.85).view
    expect(mid.spinClock).toBe(212)
    expect(mid.paceClock).toBeLessThan(258)
  })

  it('holds one view per scene when motion is reduced', () => {
    for (let i = 0; i < SCENES; i++)
      expect(sameView(at(i + 0.01, true).view, at(i + 0.99, true).view)).toBe(true)
  })

  it('starts scenes in order and ends exactly at the bottom of the page', () => {
    const total = SCREENS.reduce((a, b) => a + b, 0)
    for (const visible of [1, 0.58]) {
      const starts = sceneStarts(visible)
      expect(starts).toHaveLength(SCENES + 1)
      expect(starts).toEqual([...starts].sort((a, b) => a - b))
      expect(starts[SCENES]).toBeCloseTo(total - visible)
    }
  })
})
