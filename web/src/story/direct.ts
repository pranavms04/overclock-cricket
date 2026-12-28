import type { ClockStatus } from '../domain/clock'
import type { CameraName } from '../three/cameras'
import { timeline } from '../three/delivery'
import { clamp01, type Bowling, type Shot } from '../three/pose'
import type { StoryFrame } from '../three/storyFrame'

/**
 * The story as pure functions of scroll position, so it plays the same in both directions.
 * Everything here is staging. The only measurements are the ones passed in as `StoryNumbers`.
 */
export interface StoryNumbers {
  paceSeconds: number
  spinSeconds: number
}

export interface StoryView {
  scene: number
  camera: CameraName
  kind: Bowling
  shot: Shot
  remaining: number
  status: ClockStatus
  penalised: boolean
  dew: number
  split: boolean
  paths: 'none' | 'turn' | 'turn-both' | 'fan' | 'hit'
  /** Which cause of lost time is on show in scene 2: 0 to 2. */
  beat: number
  /** Stopwatches in scene 4, whole seconds. */
  paceClock: number
  spinClock: number
}

/** Height of each scene in screens. More scroll means a slower scene. */
export const SCREENS = [1.5, 2.6, 2.2, 1.9, 2, 2, 1.3] as const
export const SCENES = SCREENS.length

/** A telling moment from each scene, for people who prefer no motion. */
const STILL = [0.62, 0.16, 0.9, 0.86, 0.92, 0.45, 0.5] as const

/**
 * Scroll distances, in screens, at which each scene begins, plus the end of the last. Scenes
 * change as their text crosses the middle of the reading area, which is `visible` screens tall.
 */
export function sceneStarts(visible: number): number[] {
  const starts = [0]
  let total = 0
  SCREENS.forEach((height, i) => {
    total += height
    starts.push(i === SCENES - 1 ? total - visible : total - visible / 2)
  })
  return starts
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u
/** Progress through part of a scene, held at 0 before it and 1 after it. */
const during = (u: number, from: number, to: number) => clamp01((u - from) / (to - from))
/** Rounded so React only hears about changes that can be seen. */
const step = (x: number, size: number) => Math.round(x / size) * size

const RESTING: StoryFrame = {
  time: null,
  pace: 0,
  spin: 0,
  shift: 1,
  inside: 0,
  signal: 0,
  grow: 0,
  settle: 0,
}

const BASE: StoryView = {
  scene: 0,
  camera: 'middle',
  kind: 'pace',
  shot: 'defend',
  remaining: 1,
  status: 'safe',
  penalised: false,
  dew: 0,
  split: false,
  paths: 'none',
  beat: 0,
  paceClock: 0,
  spinClock: 0,
}

/** Two balls stand in for an over; the bowler waits at the mark once the over is done. */
function overTime(kind: Bowling, share: number): number {
  return share >= 1 ? 0 : ((share * 2) % 1) * timeline(kind).end
}

/** `playhead` counts scenes: 2.5 is halfway through the third. */
export function directionAt(
  playhead: number,
  numbers: StoryNumbers,
  still = false,
): { view: StoryView; frame: StoryFrame } {
  const scene = Math.min(SCENES - 1, Math.max(0, Math.floor(playhead)))
  const u = still ? (STILL[scene] ?? 0.5) : clamp01(playhead - scene)
  const pace = timeline('pace')
  const spin = timeline('spin')
  const view = { ...BASE, scene }
  const frame = { ...RESTING }

  switch (scene) {
    case 0:
      frame.shift = 0
      frame.time = lerp(pace.release - 0.85, pace.contact + 1.3, u)
      view.remaining = step(1 - 0.1 * u, 0.002)
      break
    case 1: {
      view.beat = u < 0.42 ? 0 : u < 0.72 ? 1 : 2
      view.camera = (['broadcast', 'tactical', 'review'] as const)[view.beat] ?? 'broadcast'
      view.remaining = step(0.9 - 0.04 * u, 0.002)
      frame.shift = during(u, 0.46, 0.7)
      frame.signal = during(u, 0.76, 0.86)
      frame.time = view.beat === 0 ? lerp(pace.dead, pace.end, during(u, 0, 0.42)) : null
      break
    }
    case 2: {
      const late = u > 0.16
      view.camera = 'stadium'
      view.shot = 'drive'
      view.remaining = late ? 0 : step(lerp(0.86, 0, u / 0.16), 0.002)
      view.status = late ? 'late' : u > 0.1 ? 'tight' : 'safe'
      view.penalised = late
      frame.inside = during(u, 0.18, 0.5)
      frame.time =
        u < 0.5
          ? lerp(0, pace.release - 0.4, u / 0.5)
          : lerp(pace.release - 0.4, pace.contact + 2.35, during(u, 0.5, 0.97))
      frame.grow = during(frame.time, pace.contact, pace.contact + 2.35)
      view.paths = frame.grow > 0 ? 'hit' : 'none'
      break
    }
    case 3: {
      const longest = Math.max(numbers.paceSeconds, numbers.spinSeconds)
      const clock = during(u, 0.04, 0.9) * longest
      view.split = true
      view.paceClock = Math.round(Math.min(clock, numbers.paceSeconds))
      view.spinClock = Math.round(Math.min(clock, numbers.spinSeconds))
      frame.pace = overTime('pace', clock / numbers.paceSeconds)
      frame.spin = overTime('spin', clock / numbers.spinSeconds)
      break
    }
    case 4: {
      const wet = u >= 0.5
      view.camera = 'turn'
      view.kind = 'spin'
      view.remaining = 0.5
      view.dew = step(during(u, 0.4, 0.58), 0.05)
      view.paths = u < 0.3 ? 'none' : u < 0.86 ? 'turn' : 'turn-both'
      frame.time = lerp(
        spin.release - 0.35,
        spin.contact + 0.25,
        wet ? during(u, 0.6, 0.88) : during(u, 0, 0.34),
      )
      break
    }
    case 5:
      view.camera = 'stadium'
      view.remaining = 0.36
      view.dew = 0.3
      view.paths = 'fan'
      frame.grow = during(u, 0.02, 0.5)
      frame.settle = during(u, 0.55, 0.8)
      break
    default:
      view.camera = 'captain'
      view.remaining = 0.36
      view.dew = 0.3
  }
  return { view, frame }
}

export const sameView = (a: StoryView, b: StoryView) =>
  (Object.keys(a) as (keyof StoryView)[]).every((k) => a[k] === b[k])
