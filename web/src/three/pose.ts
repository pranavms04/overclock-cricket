/**
 * Player motion as pure functions of time, so it can be scrubbed both ways and unit tested.
 *
 * All angles are degrees. Players face +z in their own space; "flex" swings a limb forward.
 * A shoulder flex of -180 is straight up, reached by going down and back, as bowlers do.
 */
export interface Pose {
  /** Whole-body heading offset, e.g. the pivot after a spinner's delivery. */
  turn: number
  /** Jump height in metres. The rig keeps the lower foot on the ground otherwise. */
  air: number
  lean: number
  side: number
  twist: number
  headPitch: number
  headTurn: number
  rHip: number
  rHipOut: number
  rKnee: number
  lHip: number
  lHipOut: number
  lKnee: number
  rShoulder: number
  rArmOut: number
  rElbow: number
  lShoulder: number
  lArmOut: number
  lElbow: number
}

export const REST: Pose = {
  turn: 0,
  air: 0,
  lean: 0,
  side: 0,
  twist: 0,
  headPitch: 0,
  headTurn: 0,
  rHip: 0,
  rHipOut: 4,
  rKnee: 3,
  lHip: 0,
  lHipOut: 4,
  lKnee: 3,
  rShoulder: 0,
  rArmOut: 8,
  rElbow: 12,
  lShoulder: 0,
  lArmOut: 8,
  lElbow: 12,
}

const KEYS = Object.keys(REST) as (keyof Pose)[]
const TAU = Math.PI * 2

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
export const smooth = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Shoulders may have gone full circle, so they blend the short way round. */
export function blendPose(a: Pose, b: Pose, weight: number): Pose {
  const w = clamp01(weight)
  if (w === 1) return b
  const out = { ...a }
  for (const k of KEYS) {
    let target = b[k]
    if (k === 'rShoulder' || k === 'lShoulder' || k === 'turn')
      target += Math.round((a[k] - target) / 360) * 360
    out[k] = mix(a[k], target, w)
  }
  return out
}

export type Keyframe = readonly [time: number, pose: Partial<Pose>]

/** Monotone-ish cubic through keyframes. Missing values carry over from the frame before. */
export function samplePose(frames: readonly Keyframe[], time: number, base: Pose = REST): Pose {
  let filled = base
  const full = frames.map(([t, p]) => {
    filled = { ...filled, ...p }
    return [t, filled] as const
  })
  const first = full[0]
  const last = full[full.length - 1]
  if (!first || !last) return base
  if (time <= first[0]) return first[1]
  if (time >= last[0]) return last[1]
  const i = full.findIndex(([t]) => t > time)
  const from = full[i - 1] ?? first
  const to = full[i] ?? last
  const before = full[i - 2] ?? from
  const after = full[i + 1] ?? to
  const span = to[0] - from[0]
  const u = (time - from[0]) / span
  const out = { ...from[1] }
  for (const k of KEYS) {
    const p1 = from[1][k]
    const p2 = to[1][k]
    const inSlope = slope(before[0], before[1][k], from[0], p1, to[0], p2) * span
    const outSlope = slope(from[0], p1, to[0], p2, after[0], after[1][k]) * span
    const u2 = u * u
    const u3 = u2 * u
    out[k] =
      (2 * u3 - 3 * u2 + 1) * p1 +
      (u3 - 2 * u2 + u) * inSlope +
      (3 * u2 - 2 * u3) * p2 +
      (u3 - u2) * outSlope
  }
  return out
}

/** Zero at turning points, so a held value (a straight elbow) never overshoots. */
function slope(t0: number, v0: number, t1: number, v1: number, t2: number, v2: number): number {
  if (t1 === t0 || t2 === t1) return 0
  const a = (v1 - v0) / (t1 - t0)
  const b = (v2 - v1) / (t2 - t1)
  return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
}

/** One stride cycle (two steps). `phase` counts cycles, so tie it to distance covered. */
export function stride(phase: number, style: 'run' | 'jog' | 'walk'): Pose {
  const s = {
    run: { hip: 46, bias: 12, knee: 92, arm: 48, elbow: 88, lean: 11, air: 0.07 },
    jog: { hip: 30, bias: 8, knee: 62, arm: 30, elbow: 72, lean: 6, air: 0.03 },
    walk: { hip: 23, bias: 3, knee: 46, arm: 20, elbow: 16, lean: 1, air: 0 },
  }[style]
  const swing = (p: number) => Math.sin(p * TAU)
  const lift = (p: number) => Math.max(0, Math.cos(p * TAU)) ** 1.4
  const r = phase
  const l = phase + 0.5
  return {
    ...REST,
    air: s.air * Math.abs(Math.cos(phase * TAU)),
    lean: s.lean,
    twist: swing(r) * 7,
    headPitch: -s.lean * 0.7,
    headTurn: -swing(r) * 7,
    rHip: s.bias + swing(r) * s.hip,
    rKnee: 8 + lift(r) * s.knee,
    rHipOut: 1,
    lHip: s.bias + swing(l) * s.hip,
    lKnee: 8 + lift(l) * s.knee,
    lHipOut: 1,
    rShoulder: swing(l) * s.arm,
    rElbow: s.elbow,
    rArmOut: 10,
    lShoulder: swing(r) * s.arm,
    lElbow: s.elbow,
    lArmOut: 10,
  }
}

/** Breathing and weight shift. `seed` keeps a team from moving in unison. */
export function idle(time: number, seed = 0): Pose {
  const breath = Math.sin(time * 1.7 + seed * 2.1)
  const sway = Math.sin(time * 0.55 + seed * 3.7)
  return {
    ...REST,
    lean: 3 + breath * 0.8,
    side: sway * 2.2,
    headPitch: -2,
    headTurn: Math.sin(time * 0.31 + seed * 5) * 12,
    rHip: 2 + sway * 2,
    rKnee: 6 + Math.max(0, sway) * 9,
    rHipOut: 8,
    lHip: 2 - sway * 2,
    lKnee: 6 + Math.max(0, -sway) * 9,
    lHipOut: 8,
    rShoulder: 4 + breath * 1.5,
    rElbow: 20,
    rArmOut: 11 + breath,
    lShoulder: 4 + breath * 1.5,
    lElbow: 20,
    lArmOut: 11 + breath,
  }
}

/** Hands on knees, watching: how fielders wait as the bowler runs in. */
export function ready(time: number, seed = 0): Pose {
  const breath = Math.sin(time * 1.9 + seed * 2.1)
  return {
    ...REST,
    lean: 38 + breath,
    headPitch: -30,
    rHip: 58,
    rKnee: 62,
    rHipOut: 15,
    lHip: 58,
    lKnee: 62,
    lHipOut: 15,
    rShoulder: 58 + breath,
    rElbow: 24,
    rArmOut: 7,
    lShoulder: 58 + breath,
    lElbow: 24,
    lArmOut: 7,
  }
}

export interface Placement {
  pose: Pose
  /** Metres along the pitch from the middle; the bowler travels towards -z. */
  z: number
}

export type Bowling = 'pace' | 'spin'

export interface BowlingAction {
  /** Seconds from the start of the run-up. */
  release: number
  end: number
  /** Where the run-up starts and where the front foot lands. */
  markZ: number
  creaseZ: number
}

export const ACTIONS: Record<Bowling, BowlingAction> = {
  pace: { release: 3.62, end: 5.3, markZ: 29, creaseZ: 10.25 },
  spin: { release: 2.36, end: 3.7, markZ: 15.6, creaseZ: 10.25 },
}

const PACE_DELIVERY: readonly Keyframe[] = [
  // Gather: a high leap with the front arm reaching up.
  [
    3.02,
    {
      air: 0.1,
      lean: 2,
      twist: -14,
      side: -4,
      rHip: 8,
      rKnee: 28,
      lHip: 62,
      lKnee: 82,
      rShoulder: 42,
      rElbow: 96,
      rArmOut: 12,
      lShoulder: 88,
      lElbow: 60,
      lArmOut: 8,
      headPitch: 0,
      headTurn: 14,
    },
  ],
  [
    3.2,
    {
      air: 0.42,
      lean: -8,
      twist: -42,
      side: -8,
      rHip: 22,
      rKnee: 46,
      lHip: 72,
      lKnee: 88,
      rShoulder: 34,
      rElbow: 70,
      lShoulder: 158,
      lElbow: 16,
      headTurn: 38,
    },
  ],
  // Back foot down, bowling arm drops behind and straightens.
  [
    3.38,
    {
      air: 0,
      lean: -14,
      twist: -48,
      side: -12,
      rHip: 4,
      rKnee: 24,
      lHip: 58,
      lKnee: 34,
      rShoulder: -38,
      rElbow: 0,
      rArmOut: 14,
      lShoulder: 166,
      lElbow: 8,
      headTurn: 44,
    },
  ],
  // Front leg braces.
  [
    3.52,
    {
      air: 0,
      lean: 0,
      twist: -22,
      side: -10,
      rHip: -26,
      rKnee: 26,
      lHip: 42,
      lKnee: 4,
      rShoulder: -122,
      rElbow: 0,
      rArmOut: 10,
      lShoulder: 96,
      lElbow: 40,
      headTurn: 20,
    },
  ],
  // Release: arm straight and high, chest driving over the front leg.
  [
    3.62,
    {
      lean: 22,
      twist: 12,
      side: -6,
      rHip: -34,
      rKnee: 42,
      lHip: 34,
      lKnee: 2,
      rShoulder: -204,
      rElbow: 0,
      rArmOut: 6,
      lShoulder: 22,
      lElbow: 78,
      headPitch: -16,
      headTurn: -8,
    },
  ],
  [
    3.76,
    {
      lean: 54,
      twist: 40,
      side: 4,
      rHip: -8,
      rKnee: 78,
      lHip: 40,
      lKnee: 14,
      rShoulder: -300,
      rElbow: 4,
      rArmOut: -8,
      lShoulder: -42,
      lElbow: 60,
      headPitch: -36,
      headTurn: -30,
    },
  ],
  [
    3.98,
    {
      air: 0.03,
      lean: 58,
      twist: 46,
      rHip: 58,
      rKnee: 66,
      lHip: 6,
      lKnee: 26,
      rShoulder: -342,
      rElbow: 26,
      rArmOut: -14,
      lShoulder: -56,
      lElbow: 40,
      headPitch: -40,
    },
  ],
  [
    4.3,
    {
      air: 0,
      lean: 34,
      twist: 16,
      side: 0,
      rHip: 22,
      rKnee: 22,
      lHip: -8,
      lKnee: 52,
      rShoulder: -352,
      rElbow: 54,
      rArmOut: 8,
      lShoulder: -12,
      lElbow: 52,
      headPitch: -24,
      headTurn: -8,
    },
  ],
]

const SPIN_DELIVERY: readonly Keyframe[] = [
  // Side-on and upright: no leap, the front arm leads.
  [
    1.72,
    {
      air: 0,
      lean: 0,
      twist: -30,
      side: -2,
      rHip: 6,
      rKnee: 16,
      lHip: 34,
      lKnee: 48,
      rShoulder: 34,
      rElbow: 84,
      rArmOut: 18,
      lShoulder: 92,
      lElbow: 46,
      headTurn: 26,
      headPitch: 0,
    },
  ],
  [
    1.98,
    {
      air: 0.03,
      lean: -5,
      twist: -58,
      side: -6,
      rHip: 2,
      rKnee: 18,
      lHip: 46,
      lKnee: 34,
      rShoulder: -20,
      rElbow: 0,
      rArmOut: 26,
      lShoulder: 142,
      lElbow: 12,
      headTurn: 54,
    },
  ],
  [
    2.2,
    {
      air: 0,
      lean: 1,
      twist: -30,
      side: -10,
      rHip: -16,
      rKnee: 16,
      lHip: 26,
      lKnee: 6,
      rShoulder: -112,
      rElbow: 0,
      rArmOut: 24,
      lShoulder: 92,
      lElbow: 34,
      headTurn: 28,
    },
  ],
  [
    2.36,
    {
      turn: 0,
      lean: 9,
      twist: 14,
      side: -9,
      rHip: -20,
      rKnee: 30,
      lHip: 18,
      lKnee: 3,
      rShoulder: -194,
      rElbow: 0,
      rArmOut: 20,
      lShoulder: 26,
      lElbow: 70,
      headPitch: -6,
      headTurn: -10,
    },
  ],
  // Pivot on the front foot.
  [
    2.62,
    {
      turn: 62,
      lean: 24,
      twist: 34,
      side: 0,
      rHip: 28,
      rKnee: 62,
      lHip: 10,
      lKnee: 8,
      rShoulder: -296,
      rElbow: 10,
      rArmOut: 0,
      lShoulder: -34,
      lElbow: 64,
      headPitch: -14,
      headTurn: -52,
    },
  ],
  [
    2.95,
    {
      turn: 84,
      lean: 14,
      twist: 14,
      rHip: 14,
      rKnee: 18,
      rHipOut: 12,
      lHip: 0,
      lKnee: 12,
      rShoulder: -346,
      rElbow: 34,
      rArmOut: 8,
      lShoulder: -8,
      lElbow: 34,
      headPitch: -8,
      headTurn: -58,
    },
  ],
]

/** The bowler's body and position at `time` seconds into the action. */
export function bowlingAt(kind: Bowling, time: number): Placement {
  const a = ACTIONS[kind]
  const frames = kind === 'pace' ? PACE_DELIVERY : SPIN_DELIVERY
  const gather = frames[0]?.[0] ?? 0
  const z = bowlerZ(kind, time)
  const covered = a.markZ - z
  // Step length sets cadence, so feet do not skate.
  const cycle = kind === 'pace' ? 3.1 : 1.75
  const start = smooth(time / 0.55)
  let pose = stride(covered / cycle + 0.12, kind === 'pace' ? 'run' : 'jog')
  if (kind === 'spin')
    pose = { ...pose, lean: 2, rShoulder: 38, rElbow: 92, lShoulder: 32, lElbow: 86 }
  pose = blendPose(idle(0), pose, start)
  if (time > gather - 0.22)
    pose = blendPose(pose, samplePose(frames, time), smooth((time - gather + 0.22) / 0.22))
  const last = frames[frames.length - 1]?.[0] ?? a.end
  if (time > last) {
    const settle = smooth((time - last) / (a.end - last))
    pose = blendPose(pose, { ...ready(0), turn: 0 }, settle)
  }
  return { pose, z }
}

export function bowlerZ(kind: Bowling, time: number): number {
  const a = ACTIONS[kind]
  const t = Math.max(0, time)
  // Position is the integral of a simple speed curve: build up, hold, then brake.
  const top = kind === 'pace' ? 7.1 : 3.1
  const build = kind === 'pace' ? 1.5 : 0.7
  const run = (x: number) => (x < build ? (top * x * x) / (2 * build) : top * (x - build / 2))
  // Scale so the front foot lands exactly on the crease at release.
  const scale = (a.markZ - a.creaseZ) / run(a.release)
  if (t <= a.release) return a.markZ - run(t) * scale
  const after = t - a.release
  const brake = kind === 'pace' ? 1.25 : 0.55
  const x = Math.min(after, brake)
  const speed = top * scale * (kind === 'pace' ? 0.62 : 0.45)
  return a.creaseZ - speed * (x - (x * x) / (2 * brake))
}

export const WALK_SPEED = 1.9

/** Walking back to the mark: long for a pace bowler, short for a spinner. */
export function walkBackAt(kind: Bowling, time: number): Placement & { duration: number } {
  const from = bowlerZ(kind, ACTIONS[kind].end)
  const distance = ACTIONS[kind].markZ - from
  const duration = distance / WALK_SPEED + 1.2
  const walked = Math.min(distance, Math.max(0, time - 0.3) * WALK_SPEED)
  const turning = smooth(time / 0.7)
  const arriving = smooth((time - (duration - 0.9)) / 0.9)
  let pose = blendPose(ready(0), stride(walked / 1.55, 'walk'), turning)
  pose = blendPose(pose, idle(0), arriving)
  // Turn away, walk, then turn back to face the batter.
  return { pose: { ...pose, turn: 180 * turning + 180 * arriving }, z: from + walked, duration }
}

/** Standing to jogging to standing over `distance` metres. */
export function fieldMoveAt(
  distance: number,
  time: number,
): { pose: Pose; travelled: number; done: boolean } {
  const speed = 4.2
  const duration = distance / speed + 0.8
  const u = clamp01(time / duration)
  const travelled = distance * smooth(u)
  const moving = Math.min(smooth(u / 0.15), smooth((1 - u) / 0.15))
  return {
    pose: blendPose(idle(time), stride(travelled / 2.2, 'jog'), moving),
    travelled,
    done: u >= 1,
  }
}

export type Shot = 'defend' | 'drive'

export type Vec3 = readonly [number, number, number]

export interface BatPose {
  body: Pose
  /** Grip and blade direction in the batter's own space (left is +x, towards the bowler). */
  hands: Vec3
  blade: Vec3
}

interface BatFrame {
  at: number
  body: Partial<Pose>
  hands: Vec3
  blade: Vec3
}

const STANCE: Partial<Pose> = {
  lean: 24,
  twist: 8,
  headPitch: -8,
  headTurn: 62,
  rHip: 32,
  rKnee: 38,
  rHipOut: 11,
  lHip: 32,
  lKnee: 38,
  lHipOut: 11,
}

/** Times are relative to the ball reaching the bat (0). */
const SHOTS: Record<Shot, readonly BatFrame[]> = {
  defend: [
    { at: -1.1, body: STANCE, hands: [-0.08, 0.8, 0.36], blade: [-0.22, -0.95, 0.12] },
    {
      at: -0.45,
      body: { lean: 20, twist: -12, headTurn: 70 },
      hands: [-0.22, 1.02, 0.28],
      blade: [-0.72, 0.62, -0.1],
    },
    {
      at: -0.12,
      body: {
        lean: 30,
        twist: 4,
        lHip: 38,
        lKnee: 34,
        lHipOut: 33,
        rKnee: 30,
        rHip: 18,
        rHipOut: 16,
      },
      hands: [0.2, 0.92, 0.38],
      blade: [-0.42, -0.88, 0.1],
    },
    {
      at: 0,
      body: { lean: 33, side: -10, headPitch: 6, headTurn: 58 },
      hands: [0.4, 0.93, 0.4],
      blade: [-0.2, -0.98, 0.02],
    },
    { at: 0.5, body: {}, hands: [0.42, 0.92, 0.4], blade: [-0.17, -0.98, 0.02] },
    { at: 1.4, body: STANCE, hands: [-0.08, 0.8, 0.36], blade: [-0.22, -0.95, 0.12] },
  ],
  drive: [
    { at: -1.1, body: STANCE, hands: [-0.08, 0.8, 0.36], blade: [-0.22, -0.95, 0.12] },
    {
      at: -0.42,
      body: { lean: 14, twist: -34, headTurn: 78, lHipOut: 16 },
      hands: [-0.38, 1.24, 0.2],
      blade: [-0.6, 0.76, -0.24],
    },
    {
      at: -0.14,
      body: { lean: 18, twist: -12, lHip: 30, lKnee: 16, lHipOut: 30, rHipOut: 18 },
      hands: [-0.06, 1.0, 0.4],
      blade: [-0.93, -0.3, 0.2],
    },
    {
      at: 0,
      body: { lean: 14, twist: 20, headTurn: 48, rKnee: 34 },
      hands: [0.3, 0.98, 0.46],
      blade: [0.1, -0.86, 0.5],
    },
    {
      at: 0.14,
      body: { lean: 4, twist: 52, headTurn: 24, headPitch: -12 },
      hands: [0.5, 1.3, 0.3],
      blade: [0.85, 0.35, 0.38],
    },
    {
      at: 0.36,
      body: { lean: -7, twist: 66, turn: 14, headTurn: 14, headPitch: -16, rHip: 8, rKnee: 44 },
      hands: [0.36, 1.62, 0.1],
      blade: [0.3, 0.42, -0.86],
    },
    { at: 1.1, body: {}, hands: [0.36, 1.58, 0.12], blade: [0.26, 0.3, -0.92] },
    {
      at: 2.1,
      body: { ...STANCE, turn: 0 },
      hands: [-0.08, 0.8, 0.36],
      blade: [-0.22, -0.95, 0.12],
    },
  ],
}

export function battingAt(shot: Shot, time: number): BatPose {
  const frames = SHOTS[shot]
  const body = samplePose(
    frames.map((f) => [f.at, f.body] as const),
    time,
  )
  const next = frames.findIndex((f) => f.at > time)
  const a = frames[next === -1 ? frames.length - 1 : Math.max(0, next - 1)]
  const b = frames[next === -1 ? frames.length - 1 : next]
  if (!a || !b) throw new Error('shot has no frames')
  const u = b.at === a.at ? 0 : smooth((time - a.at) / (b.at - a.at))
  const lerp = (p: Vec3, q: Vec3): Vec3 => [
    mix(p[0], q[0], u),
    mix(p[1], q[1], u),
    mix(p[2], q[2], u),
  ]
  return { body, hands: lerp(a.hands, b.hands), blade: lerp(a.blade, b.blade) }
}
