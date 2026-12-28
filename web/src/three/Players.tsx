import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { aimBat, makeBat, playerGeometry, Rig, type Kit } from './body'
import { ballAt, BATTER, batterAt, STUMPS_Z, timeline } from './delivery'
import type { StoryFrame } from './storyFrame'
import {
  ACTIONS,
  battingAt,
  blendPose,
  bowlingAt,
  fieldMoveAt,
  idle,
  ready,
  smooth,
  stride,
  walkBackAt,
  type Bowling,
  type Pose,
  type Shot,
  type Vec3,
} from './pose'

const MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })

/** Four floodlights throw four soft shadows: one shared decal per player. */
const shadowTexture = (() => {
  let texture: THREE.Texture | undefined
  return () => {
    if (texture) return texture
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const c = canvas.getContext('2d')
    if (c) {
      c.translate(64, 64)
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2)
        const g = c.createLinearGradient(0, 0, 60, 0)
        g.addColorStop(0, 'rgba(0,0,0,.34)')
        g.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = g
        c.beginPath()
        c.ellipse(28, 0, 32, 7, 0, 0, Math.PI * 2)
        c.fill()
      }
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 18)
      g.addColorStop(0, 'rgba(0,0,0,.5)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g
      c.fillRect(-20, -20, 40, 40)
    }
    return (texture = new THREE.CanvasTexture(canvas))
  }
})()

const SHADOW_GEOMETRY = new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2).rotateY(Math.PI / 4)

interface PlayerProps {
  kit: Kit
  tone?: number
  /** Called every frame to pose the rig. Swap this component for a GLB later. */
  animate: (rig: Rig, dt: number) => void
  bat?: boolean
  /** Draws a disc underfoot so the player can be found from high cameras. */
  marked?: boolean
  /** Shows the player only to cameras that have this layer enabled. */
  layer?: number
}

export function Player({
  kit,
  tone = 0,
  animate,
  bat = false,
  marked = false,
  layer = 0,
}: PlayerProps) {
  const { rig, blade } = useMemo(() => {
    const made = new Rig(kit, tone, MATERIAL)
    const b = bat ? makeBat() : null
    if (b) {
      b.name = 'bat'
      made.root.add(b)
    }
    return { rig: made, blade: b }
  }, [kit, tone, bat])
  const shadow = useRef<THREE.Mesh>(null)
  useEffect(() => () => rig.mesh.skeleton.dispose(), [rig])
  useEffect(() => {
    rig.root.traverse((o) => o.layers.set(layer))
    shadow.current?.layers.set(layer)
  }, [rig, layer])

  useFrame((_, dt) => {
    animate(rig, dt)
    shadow.current?.position.set(rig.root.position.x, 0.03, rig.root.position.z)
  })
  return (
    <>
      <primitive object={rig.root} userData-hasBat={Boolean(blade)} />
      <mesh ref={shadow} geometry={SHADOW_GEOMETRY} renderOrder={1}>
        <meshBasicMaterial map={shadowTexture()} transparent depthWrite={false} />
        {marked && (
          <mesh rotation-x={-Math.PI / 2} position-y={0.05}>
            <circleGeometry args={[1.15, 28]} />
            <meshBasicMaterial color="#f4f1e6" toneMapped={false} />
          </mesh>
        )}
      </mesh>
    </>
  )
}

export interface Clock {
  time: number
}

/** Same positions as the 2D plan, in metres. */
export const FIELD: readonly (readonly [number, number])[] = [
  [-59, -14],
  [-31, 52],
  [30, 53],
  [40, -45],
  [-15, -24],
  [-22, 3],
  [-11, 24],
  [18, -16],
]
export const FIFTH_DEEP = [59, 14] as const
export const FIFTH_INSIDE = [21, 9] as const

/** Where three fielders go when the captain changes the field. */
const SHIFT: Readonly<Record<number, readonly [number, number]>> = {
  1: [-52, 34],
  5: [-19, 17],
  7: [25, -3],
}
/** The fielder who asks for a review. */
const REVIEWER = 4

/** Places a player part-way along a jog, for motion that is scrubbed rather than timed. */
function jogBetween(
  rig: Rig,
  from: readonly [number, number],
  to: readonly [number, number],
  u: number,
  rest: Pose,
) {
  const dx = to[0] - from[0]
  const dz = to[1] - from[1]
  const along = smooth(u)
  rig.root.position.set(from[0] + dx * along, 0, from[1] + dz * along)
  const moving = Math.min(smooth(u / 0.12), smooth((1 - u) / 0.12))
  if (moving > 0) faceTo(rig, to[0], to[1])
  else faceTo(rig, 0, -5)
  rig.apply(blendPose(rest, stride((Math.hypot(dx, dz) * along) / 2.2, 'jog'), moving))
}

const signalHand = new THREE.Vector3()
const ELBOW_OUT = new THREE.Vector3(1, 0.25, 0.2)
/** One forearm across the other: a "T", asking the umpires to look again. */
function askForReview(rig: Rig, amount: number) {
  if (amount <= 0) return
  const up = smooth(amount)
  const rest = { ...idle(0, 5), headTurn: 0 }
  // Right forearm upright, left forearm level across the top of it.
  rig.apply(blendPose(rest, { ...rest, rShoulder: 34, rElbow: 146, rArmOut: 0 }, up))
  rig.reach('l', signalHand.set(0.24 - 0.46 * up, 0.9 + 0.66 * up, 0.12 + 0.12 * up), ELBOW_OUT)
}

const faceTo = (rig: Rig, x: number, z: number) => {
  rig.root.rotation.y = Math.atan2(x - rig.root.position.x, z - rig.root.position.z)
}

/** Walks in with the bowler, then settles into the ready position. */
function waiting(clock: Clock, kind: Bowling, seed: number): Pose {
  const t = timeline(kind)
  const crouch =
    smooth((clock.time - t.release + 1.3) / 0.7) *
    (1 - smooth((clock.time - t.contact - 0.7) / 0.8))
  return blendPose(idle(clock.time, seed), ready(clock.time, seed), crouch)
}

export function Fielders({
  clockRef,
  kind,
  penalised,
  still,
  marked,
  frameRef,
}: {
  clockRef: RefObject<Clock>
  kind: Bowling
  penalised: boolean
  still: boolean
  marked: boolean
  frameRef?: RefObject<StoryFrame>
}) {
  return (
    <>
      {FIELD.map(([x, z], i) => (
        <Player
          key={i}
          kit="fielding"
          marked={marked}
          tone={i}
          animate={(rig) => {
            rig.root.position.set(x, 0, z)
            faceTo(rig, 0, -5)
            const rest = waiting(clockRef.current, kind, i + 1)
            const to = SHIFT[i]
            if (frameRef && to) jogBetween(rig, [x, z], to, frameRef.current.shift, rest)
            else rig.apply(rest)
            if (frameRef && i === REVIEWER) askForReview(rig, frameRef.current.signal)
          }}
        />
      ))}
      <Player
        kit="keeping"
        marked={marked}
        tone={2}
        animate={(rig) => {
          const back = kind === 'pace' ? -20 : -11.6
          rig.root.position.set(-0.5, 0, back)
          faceTo(rig, 0, 10)
          const t = waiting(clockRef.current, kind, 11)
          rig.apply(t)
        }}
      />
      <PenaltyFielder
        marked={marked}
        clockRef={clockRef}
        kind={kind}
        penalised={penalised}
        still={still}
        frameRef={frameRef}
      />
    </>
  )
}

/** The fielder who has to leave the rope. Jogs in on a penalty and back out when it clears. */
function PenaltyFielder({
  clockRef,
  kind,
  penalised,
  still,
  marked,
  frameRef,
}: {
  clockRef: RefObject<Clock>
  kind: Bowling
  penalised: boolean
  still: boolean
  marked: boolean
  frameRef?: RefObject<StoryFrame>
}) {
  const move = useRef<{ inside: boolean; from: readonly [number, number]; t: number }>({
    inside: penalised,
    from: penalised ? FIFTH_INSIDE : FIFTH_DEEP,
    t: 99,
  })
  return (
    <Player
      kit="fielding"
      marked={marked}
      tone={1}
      animate={(rig, dt) => {
        if (frameRef) {
          const rest = waiting(clockRef.current, kind, 9)
          jogBetween(rig, FIFTH_DEEP, FIFTH_INSIDE, frameRef.current.inside, rest)
          return
        }
        const m = move.current
        if (m.inside !== penalised) {
          m.inside = penalised
          m.from = [rig.root.position.x, rig.root.position.z]
          m.t = 0
        }
        // The scene hurries this jog so the effect follows the control closely.
        m.t += dt * 2.4
        const to = penalised ? FIFTH_INSIDE : FIFTH_DEEP
        const dx = to[0] - m.from[0]
        const dz = to[1] - m.from[1]
        const distance = Math.hypot(dx, dz)
        const step = fieldMoveAt(distance, still ? 1e6 : m.t)
        const u = distance === 0 ? 1 : step.travelled / distance
        rig.root.position.set(m.from[0] + dx * u, 0, m.from[1] + dz * u)
        if (step.done) faceTo(rig, 0, -5)
        else faceTo(rig, to[0], to[1])
        rig.apply(step.done ? waiting(clockRef.current, kind, 9) : step.pose)
      }}
    />
  )
}

/** The bowler from the top of the run-up to being back at the mark. */
export function bowlerPlace(kind: Bowling, now: number) {
  const { end } = ACTIONS[kind]
  const { dead } = timeline(kind)
  return now < dead ? bowlingAt(kind, Math.min(now, end)) : walkBackAt(kind, now - dead)
}

export function Bowler({
  clockRef,
  kind,
  layer = 0,
}: {
  clockRef: RefObject<Clock>
  kind: Bowling
  layer?: number
}) {
  const seam = useRef<THREE.Mesh>(null)
  const t = timeline(kind)
  return (
    <>
      <Player
        kit="fielding"
        layer={layer}
        tone={kind === 'pace' ? 1 : 0}
        animate={(rig) => {
          const now = clockRef.current.time
          const { pose, z } = bowlerPlace(kind, now)
          rig.root.position.set(1.15, 0, z)
          rig.root.rotation.y = Math.PI
          rig.apply(pose)
          if (seam.current) {
            seam.current.visible = now < t.release || now > t.dead + 1
            rig.rightHand.getWorldPosition(seam.current.position)
          }
        }}
      />
      <mesh ref={seam} geometry={BALL} material={LEATHER} onUpdate={(m) => m.layers.set(layer)} />
    </>
  )
}

const BALL = new THREE.SphereGeometry(0.036, 16, 12)
// Slightly larger in flight, or it vanishes at stadium distance.
const LEATHER = new THREE.MeshStandardMaterial({
  color: '#b3212c',
  roughness: 0.35,
  emissive: '#5a0c12',
  emissiveIntensity: 0.5,
})
const SEAM = new THREE.MeshStandardMaterial({ color: '#f1e6d0', roughness: 0.8 })
const TRAIL = 14

/** Where the ball leaves the hand, read off the rig itself so the two always agree. */
export function releasePoint(kind: Bowling): Vec3 {
  const rig = new Rig('fielding', 0, MATERIAL)
  const { pose, z } = bowlingAt(kind, ACTIONS[kind].release)
  rig.root.position.set(1.15, 0, z)
  rig.root.rotation.y = Math.PI
  rig.apply(pose)
  const p = rig.rightHand.getWorldPosition(new THREE.Vector3())
  rig.mesh.skeleton.dispose()
  return [p.x, p.y, p.z]
}

export function Ball({
  clockRef,
  kind,
  shot,
  dew,
}: {
  clockRef: RefObject<Clock>
  kind: Bowling
  shot: Shot
  dew: number
}) {
  const hand = useMemo(() => releasePoint(kind), [kind])
  const ball = useRef<THREE.Group>(null)
  const trail = useRef<THREE.InstancedMesh>(null)
  const at = useMemo(() => new THREE.Matrix4(), [])
  const trailMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#f4f1e6',
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    [],
  )
  useEffect(() => () => trailMaterial.dispose(), [trailMaterial])

  useFrame(({ camera }) => {
    const now = clockRef.current.time
    const p = ballAt(kind, shot, now, hand, dew)
    if (!ball.current || !trail.current) return
    ball.current.visible = trail.current.visible = p !== null
    if (!p) return
    const far = camera.position.distanceTo(ball.current.position.set(...p))
    const size = Math.max(1, Math.min(9, far / 11))
    ball.current.scale.setScalar(size)
    ball.current.rotation.set(-now * 26, 0.4, 0)
    for (let i = 0; i < TRAIL; i++) {
      const q = ballAt(kind, shot, now - (i + 1) * 0.013, hand, dew) ?? p
      const s = size * (1 - (i + 1) / (TRAIL + 1)) * 0.8
      trail.current.setMatrixAt(i, at.makeScale(s, s, s).setPosition(...q))
    }
    trail.current.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <group ref={ball}>
        <mesh geometry={BALL} material={LEATHER} castShadow />
        <mesh material={SEAM}>
          <torusGeometry args={[0.0362, 0.0025, 6, 28]} />
        </mesh>
      </group>
      <instancedMesh ref={trail} args={[BALL, trailMaterial, TRAIL]} frustumCulled={false} />
    </>
  )
}

const batOf = (rig: Rig) => rig.root.getObjectByName('bat')
const grip = new THREE.Vector3()

/** Both hands stay on the handle whatever the bat does. */
export function applyBat(rig: Rig, { body, hands, blade }: ReturnType<typeof battingAt>): void {
  rig.apply(body)
  const bat = batOf(rig)
  if (bat) aimBat(bat, hands, blade)
  const length = Math.hypot(...blade)
  // Top hand is the left hand for a right-handed batter.
  const along = (d: number) =>
    grip.set(
      hands[0] + (blade[0] / length) * d,
      hands[1] + (blade[1] / length) * d,
      hands[2] + (blade[2] / length) * d,
    )
  rig.reach('l', along(-0.11))
  rig.reach('r', along(0.03))
}

export function Batters({
  clockRef,
  kind,
  shot,
}: {
  clockRef: RefObject<Clock>
  kind: Bowling
  shot: Shot
}) {
  return (
    <>
      <Player
        kit="batting"
        tone={3}
        bat
        animate={(rig) => {
          rig.root.position.set(...BATTER)
          rig.root.rotation.y = -Math.PI / 2
          applyBat(rig, batterAt(kind, shot, clockRef.current.time))
        }}
      />
      <Player
        kit="batting"
        tone={2}
        bat
        animate={(rig) => {
          // Non-striker leans on the bat, then backs up as the ball is bowled.
          const t = timeline(kind)
          const go =
            smooth((clockRef.current.time - t.release + 0.4) / 1) *
            (1 - smooth((clockRef.current.time - t.dead) / 1.5))
          rig.root.position.set(-1.75, 0, STUMPS_Z - 0.9 - go * 1.1)
          rig.root.rotation.y = Math.PI
          const body = blendPose(
            idle(clockRef.current.time, 6),
            { ...ready(0), lean: 18 },
            go * 0.6,
          )
          applyBat(rig, { body, hands: [-0.16, 0.87, 0.24], blade: [-0.12, -0.96, 0.18] })
        }}
      />
    </>
  )
}

/** Builds shared meshes ahead of time so the first frame does not stall. */
export const warmUp = () => playerGeometry('fielding', 0)
