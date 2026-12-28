import {
  ACTIONS,
  battingAt,
  walkBackAt,
  type BatPose,
  type Bowling,
  type Shot,
  type Vec3,
} from './pose'

/**
 * One ball, from the top of the run-up to the bowler being back at the mark.
 * Durations are choreography for the scene, not measurements.
 */
export const STUMPS_Z = 10.06
export const BATTER: Vec3 = [0.62, 0, -8.75]
const CONTACT: Vec3 = [0.12, 0.55, -8.35]

const FLIGHT: Record<Bowling, { toBounce: number; toBat: number; loop: number; bounceZ: number }> =
  {
    pace: { toBounce: 0.42, toBat: 0.2, loop: 0.12, bounceZ: -3.2 },
    spin: { toBounce: 0.78, toBat: 0.32, loop: 0.95, bounceZ: -4.6 },
  }

export interface Timeline {
  release: number
  bounce: number
  contact: number
  /** Ball is dead and the bowler starts back. */
  dead: number
  end: number
}

export function timeline(kind: Bowling): Timeline {
  const { release, end } = ACTIONS[kind]
  const f = FLIGHT[kind]
  const contact = release + f.toBounce + f.toBat
  const dead = Math.max(end, contact + 2.6)
  return {
    release,
    bounce: release + f.toBounce,
    contact,
    dead,
    end: dead + walkBackAt(kind, 0).duration,
  }
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u

/** Lob: straight along the ground plane, a parabola of height `h` above the chord. */
function lob(a: Vec3, b: Vec3, h: number, u: number): Vec3 {
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u) + 4 * h * u * (1 - u), lerp(a[2], b[2], u)]
}

/** Where a shot ends: a push into the covers, or a big hit towards the open side. */
export const SHOT_END: Record<Shot, Vec3> = { defend: [-9, 0.04, 2], drive: [70, 1.5, 24] }

/**
 * Ball position after release, or null once it is dead. Dew shortens the turn a spinner gets.
 * `hand` is where the ball leaves the bowler's fingers.
 */
export function ballAt(
  kind: Bowling,
  shot: Shot,
  time: number,
  hand: Vec3,
  dew: number,
): Vec3 | null {
  const t = timeline(kind)
  const f = FLIGHT[kind]
  if (time < t.release) return null
  // Spin pitches wide and turns in; a wet ball grips less, so it starts straighter.
  const turn = kind === 'spin' ? 0.55 * (1 - 0.75 * dew) : 0.06
  const bounce: Vec3 = [CONTACT[0] - turn, 0.04, f.bounceZ]
  if (time < t.bounce) return lob(hand, bounce, f.loop, (time - t.release) / f.toBounce)
  if (time < t.contact) return lob(bounce, CONTACT, 0.1, (time - t.bounce) / f.toBat)
  const after = time - t.contact
  const end = SHOT_END[shot]
  if (shot === 'drive') {
    const u = after / 2.4
    return u > 1 ? null : lob(CONTACT, end, 15, u)
  }
  const u = Math.min(1, after / 1.8)
  const roll = 1 - (1 - u) ** 2
  const hop = Math.max(0, 0.5 * (1 - u * 5))
  return after > 2.6
    ? null
    : [lerp(CONTACT[0], end[0], roll), 0.04 + hop, lerp(CONTACT[2], end[2], roll)]
}

export const batterAt = (kind: Bowling, shot: Shot, time: number): BatPose =>
  battingAt(shot, time - timeline(kind).contact)
