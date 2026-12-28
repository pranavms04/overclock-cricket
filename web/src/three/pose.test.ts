import { describe, expect, it } from 'vitest'
import { ACTIONS, battingAt, blendPose, bowlerZ, bowlingAt, idle, REST, walkBackAt } from './pose'
import { ballAt, timeline } from './delivery'

const steps = (from: number, to: number, n = 60) =>
  Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)

describe.each(['pace', 'spin'] as const)('%s action', (kind) => {
  const { release, end, creaseZ, markZ } = ACTIONS[kind]

  it('keeps the bowling arm straight from shoulder height through release', () => {
    for (const t of steps(release - 0.2, release)) {
      const { rElbow, rShoulder } = bowlingAt(kind, t).pose
      if (rShoulder <= -90) expect(Math.abs(rElbow), `t=${t}`).toBeLessThan(1)
    }
    expect(bowlingAt(kind, release).pose.rShoulder).toBeLessThan(-180)
  })

  it('starts at the mark, releases from the crease and never runs backwards', () => {
    expect(bowlerZ(kind, 0)).toBeCloseTo(markZ)
    expect(bowlerZ(kind, release)).toBeCloseTo(creaseZ)
    const path = steps(0, end).map((t) => bowlerZ(kind, t))
    path.slice(1).forEach((z, i) => expect(z).toBeLessThanOrEqual((path[i] ?? 0) + 1e-9))
  })

  it('moves smoothly: no joint jumps between frames', () => {
    const t = timeline(kind)
    const at = (x: number) =>
      x < end ? bowlingAt(kind, x) : walkBackAt(kind, Math.max(0, x - t.dead))
    for (let x = 0; x < t.end; x += 1 / 120) {
      const a = at(x).pose
      const b = at(x + 1 / 120).pose
      for (const k of Object.keys(REST) as (keyof typeof REST)[]) {
        const gap = Math.abs(a[k] - b[k]) % 360
        expect(Math.min(gap, 360 - gap), `${k} at ${x.toFixed(3)}s`).toBeLessThan(16)
      }
    }
  })

  it('walks back to the same mark, facing the batter', () => {
    const { duration } = walkBackAt(kind, 0)
    const done = walkBackAt(kind, duration)
    expect(done.z).toBeCloseTo(markZ)
    expect(done.pose.turn % 360).toBeCloseTo(0)
  })

  it('sends an unbroken ball path from hand to bat', () => {
    const t = timeline(kind)
    const hand = [0.2, 2.2, 9] as const
    let previous = ballAt(kind, 'defend', t.release, hand, 0)
    expect(previous).toEqual([...hand])
    for (const x of steps(t.release, t.contact + 1, 400)) {
      const now = ballAt(kind, 'defend', x, hand, 0)
      if (!now || !previous) throw new Error('ball vanished')
      expect(Math.hypot(...now.map((v, i) => v - (previous?.[i] ?? 0)))).toBeLessThan(0.4)
      expect(now[1]).toBeGreaterThan(0)
      previous = now
    }
  })
})

it('gives pace a longer run-up and walk back than spin', () => {
  expect(ACTIONS.pace.markZ).toBeGreaterThan(ACTIONS.spin.markZ + 10)
  expect(walkBackAt('pace', 0).duration).toBeGreaterThan(walkBackAt('spin', 0).duration * 2)
})

it('turns the ball less in heavy dew', () => {
  const x = (dew: number) => ballAt('spin', 'defend', timeline('spin').bounce, [0, 2, 9], dew)?.[0]
  expect(x(1)).toBeGreaterThan(x(0) ?? 0)
})

it('blends shoulders the short way after a full circle', () => {
  const spun = { ...REST, rShoulder: -350 }
  expect(blendPose(spun, REST, 0.5).rShoulder).toBeCloseTo(-355)
})

it('returns to the stance after a shot', () => {
  expect(battingAt('drive', 5).hands).toEqual(battingAt('drive', -5).hands)
  expect(idle(1, 1)).not.toEqual(idle(1, 2))
})
