import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type ComponentRef, type RefObject } from 'react'
import * as THREE from 'three'
import { seeded } from '../domain/random'
import { ballAt, timeline } from './delivery'
import { releasePoint } from './Players'
import type { Vec3 } from './pose'
import type { StoryFrame } from './storyFrame'

const FLOODLIGHT = '#f4f1e6'

/** Path of a spinner's ball from hand to bat for a given amount of dew. */
export function spinPath(dew: number, hand: Vec3): Vec3[] {
  const t = timeline('spin')
  return Array.from({ length: 41 }, (_, i) => {
    const at = t.release + ((t.contact - t.release) * i) / 40
    return ballAt('spin', 'defend', Math.min(at, t.contact - 1e-4), hand, dew) ?? hand
  })
}

/** Dashed for a dry ball, solid for a wet one, so the two can be told apart without colour. */
export function TurnPaths({ wet }: { wet: boolean }) {
  const [dry, damp] = useMemo(() => {
    const hand = releasePoint('spin')
    return [spinPath(0, hand), spinPath(1, hand)] as const
  }, [])
  return (
    <>
      <Line
        points={[...dry]}
        color={FLOODLIGHT}
        lineWidth={3}
        dashed
        dashSize={0.22}
        gapSize={0.16}
      />
      {wet && <Line points={[...damp]} color={FLOODLIGHT} lineWidth={4} />}
    </>
  )
}

/** The ball hit through the gap: drawn behind it as it flies, so it reads from high up. */
export function HitPath({ frameRef }: { frameRef: RefObject<StoryFrame> }) {
  const line = useRef<ComponentRef<typeof Line>>(null)
  const points = useMemo(() => {
    const { contact } = timeline('pace')
    return Array.from(
      { length: 49 },
      (_, i): Vec3 => ballAt('pace', 'drive', contact + (i / 48) * 2.35, START, 0) ?? START,
    )
  }, [])
  useFrame(() => {
    if (line.current) line.current.geometry.instanceCount = Math.round(frameRef.current.grow * 48)
  })
  return <Line ref={line} points={points} color={FLOODLIGHT} lineWidth={4} />
}

const COUNT = 320
const STEPS = 22
const START: Vec3 = [0.12, 0.55, -8.35]

/** The one path left at the end: straight to the fielder inside the circle on the right. */
export const ANSWER_END = [25, -3] as const

/** Where one imagined shot goes: anything from a push to a hit over the rope. */
function shot(random: () => number): (u: number) => Vec3 {
  const angle = random() * Math.PI * 2
  const reach = 10 + 56 * Math.sqrt(random())
  const height = random() < 0.4 ? 0.3 : random() * 17
  const end: Vec3 = [Math.cos(angle) * reach, 0.1, Math.sin(angle) * reach]
  return (u) => [
    START[0] + (end[0] - START[0]) * u,
    START[1] + (end[1] - START[1]) * u + 4 * height * u * (1 - u),
    START[2] + (end[2] - START[2]) * u,
  ]
}

/** An illustration of many simulated futures narrowing to one. It is not simulator output. */
export function FanPaths({ frameRef }: { frameRef: RefObject<StoryFrame> }) {
  const lines = useRef<THREE.LineSegments>(null)
  const chosen = useMemo(() => {
    return Array.from({ length: 31 }, (_, i): Vec3 => {
      const u = i / 30
      const [x, z] = ANSWER_END
      return [START[0] + (x - START[0]) * u, 0.3 + 16 * u * (1 - u), START[2] + (z - START[2]) * u]
    })
  }, [])
  const [geometry, material] = useMemo(() => {
    const random = seeded(6)
    const paths = Array.from({ length: COUNT }, () => shot(random))
    const positions: number[] = []
    // All first segments, then all second ones: drawing a longer range grows every path at once.
    for (let s = 0; s < STEPS; s++)
      for (const path of paths) positions.push(...path(s / STEPS), ...path((s + 1) / STEPS))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    const m = new THREE.LineBasicMaterial({
      color: FLOODLIGHT,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
    return [g, m] as const
  }, [])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )
  const answer = useRef<THREE.Group>(null)
  useFrame(() => {
    const { grow, settle } = frameRef.current
    if (lines.current) {
      lines.current.geometry.setDrawRange(0, Math.floor(grow * STEPS) * COUNT * 2)
      const m = lines.current.material as THREE.LineBasicMaterial
      m.opacity = 0.42 * (1 - settle)
      lines.current.visible = settle < 1
    }
    if (answer.current) answer.current.visible = settle > 0.25
  })
  return (
    <>
      <lineSegments ref={lines} geometry={geometry} material={material} frustumCulled={false} />
      <group ref={answer}>
        <Line points={chosen} color={FLOODLIGHT} lineWidth={5} />
      </group>
    </>
  )
}
