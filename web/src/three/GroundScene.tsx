import { PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import type { ClockStatus } from '../domain/clock'
import { CAMERAS, fitFov, type CameraName } from './cameras'
import { timeline } from './delivery'
import { Ball, Batters, Bowler, Fielders, FIFTH_DEEP, type Clock } from './Players'
import { smooth, type Bowling, type Shot } from './pose'
import { RopeClock } from './RopeClock'
import { FanPaths, HitPath, TurnPaths } from './Paths'
import { SplitView } from './SplitView'
import { BOUNDARY, Stadium } from './Stadium'
import type { StoryFrame } from './storyFrame'

export interface GroundSceneProps {
  remaining: number
  /** Rope left after the over being previewed. */
  after?: number
  status: ClockStatus
  penalised: boolean
  camera: CameraName
  kind?: Bowling
  shot?: Shot
  dew?: number
  speed?: number
  playing?: boolean
  /** Fixed time in seconds, for scrubbing. Overrides playback. */
  at?: number
  /** Time driven from outside, frame by frame. Null means the players are waiting. */
  atRef?: RefObject<number | null>
  onTime?: (seconds: number) => void
  still?: boolean
  /** The story drives fielders, split view and ball paths through this. */
  story?: {
    frameRef: RefObject<StoryFrame>
    split: boolean
    paths: 'none' | 'turn' | 'turn-both' | 'fan' | 'hit'
    /** Changes whenever a still scene needs redrawing. */
    scene: number
  }
}

function Director({ camera, still }: { camera: CameraName; still: boolean }) {
  const move = useRef<{
    name: CameraName | null
    t: number
    from: THREE.Vector3
    look: THREE.Vector3
    fov: number
  }>({
    name: null,
    t: 1,
    from: new THREE.Vector3(),
    look: new THREE.Vector3(),
    fov: 50,
  })
  const look = useRef(new THREE.Vector3())
  const base = useRef(50)
  const goal = useMemo(() => {
    const v = CAMERAS[camera]
    return {
      position: new THREE.Vector3(...v.position),
      target: new THREE.Vector3(...v.target),
      fov: v.fov,
    }
  }, [camera])

  useFrame(({ camera: lens, size }, dt) => {
    if (!(lens instanceof THREE.PerspectiveCamera)) return
    const m = move.current
    if (m.name !== camera) {
      // The first view cuts; later changes ease over about a second.
      m.t = m.name === null || still ? 1 : 0
      m.name = camera
      m.from.copy(lens.position)
      m.look.copy(look.current)
      m.fov = base.current
    }
    m.t = Math.min(1, m.t + dt / 1.1)
    const u = smooth(m.t)
    lens.position.lerpVectors(m.from, goal.position, u)
    look.current.lerpVectors(m.look, goal.target, u)
    base.current = m.fov + (goal.fov - m.fov) * u
    lens.fov = fitFov(base.current, size.width / size.height)
    lens.updateProjectionMatrix()
    lens.lookAt(look.current)
  })
  return null
}

/** Well before any run-up: everyone breathes and the bowler stands at the mark. */
const WAITING = -1000

function Ticker({
  clockRef,
  kind,
  speed,
  playing,
  at,
  atRef,
  onTime,
}: {
  clockRef: RefObject<Clock>
  kind: Bowling
  speed: number
  playing: boolean
  at?: number
  atRef?: RefObject<number | null>
  onTime?: (s: number) => void
}) {
  const told = useRef(0)
  // Runs before the players' own frame callbacks because it mounts first.
  useFrame((_, dt) => {
    const { end } = timeline(kind)
    if (at !== undefined) clockRef.current.time = at
    else if (atRef) {
      const waited = (clockRef.current.time < WAITING / 2 ? clockRef.current.time : WAITING) + dt
      clockRef.current.time = atRef.current ?? waited
    } else if (playing)
      clockRef.current.time = (clockRef.current.time + Math.min(dt, 0.1) * speed) % end
    told.current += dt
    if (onTime && at === undefined && told.current > 0.1) {
      told.current = 0
      onTime(clockRef.current.time)
    }
  })
  return null
}

/** Red wedge from the striker through the position nobody is guarding. */
function Gap() {
  const geometry = useMemo(() => {
    const from = new THREE.Vector2(0.5, -8.7)
    const mid = Math.atan2(FIFTH_DEEP[1] - from.y, FIFTH_DEEP[0] - from.x)
    const shape = new THREE.Shape([from])
    for (let i = 0; i <= 12; i++) {
      const a = mid + ((i / 12) * 2 - 1) * 0.16
      const d = new THREE.Vector2(Math.cos(a), Math.sin(a))
      const b = from.dot(d)
      const reach = -b + Math.sqrt(b * b - from.lengthSq() + (BOUNDARY - 1) ** 2)
      shape.lineTo(from.x + d.x * reach, from.y + d.y * reach)
    }
    return new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2)
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <group>
      <mesh geometry={geometry} position-y={0.05}>
        <meshBasicMaterial
          color="#d6404a"
          transparent
          opacity={0.58}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {/* The position nobody is guarding. */}
      <mesh position={[FIFTH_DEEP[0], 0.07, FIFTH_DEEP[1]]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[2, 2.5, 40]} />
        <meshBasicMaterial color="#f4f1e6" toneMapped={false} />
      </mesh>
    </group>
  )
}

function Lights({ shadows }: { shadows: boolean }) {
  return (
    <>
      <hemisphereLight args={['#cdd8f0', '#23402a', 0.85]} />
      <directionalLight
        position={[-30, 48, 26]}
        intensity={2.5}
        color="#fff8ea"
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-camera-far={130}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <directionalLight position={[34, 44, -30]} intensity={1.5} color="#eaf0ff" />
      <directionalLight position={[30, 40, 40]} intensity={0.7} color="#fff8ea" />
    </>
  )
}

/** Redraws a paused or reduced-motion scene when its inputs change. */
function Redraw({ on }: { on: unknown }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(2), [invalidate, on])
  return null
}

export default function GroundScene({
  remaining,
  after,
  status,
  penalised,
  camera,
  kind = 'pace',
  shot = 'defend',
  dew = 0,
  speed = 1,
  playing = true,
  at,
  atRef,
  onTime,
  still = false,
  story,
}: GroundSceneProps) {
  const holder = useRef<HTMLDivElement>(null)
  const clockRef = useRef<Clock>({ time: 0 })
  const [visible, setVisible] = useState(true)
  /** 0 full, then without shadows, with a lighter crowd photo, and without surface reflections. */
  const [drop, setDrop] = useState(0)
  const small = window.matchMedia('(max-width: 768px)').matches

  useEffect(() => {
    if (!holder.current) return
    const watch = new IntersectionObserver(([e]) => setVisible(e?.isIntersecting ?? true))
    watch.observe(holder.current)
    return () => watch.disconnect()
  }, [])

  // A still scene shows the moment of release rather than an empty run-up.
  const shown = at ?? (still ? (atRef ? WAITING : timeline(kind).release) : undefined)
  return (
    <div
      ref={holder}
      className="absolute inset-0"
      aria-hidden="true"
      data-scene="3d"
      data-drop={drop}
    >
      <Canvas
        shadows="percentage"
        dpr={drop >= 3 ? 1 : [1, 2]}
        frameloop={!visible ? 'never' : still ? 'demand' : 'always'}
        camera={{ near: 0.3, far: 600, position: [-7.5, 4.2, 27], fov: 42 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping
          gl.toneMappingExposure = 1.05
        }}
      >
        <PerformanceMonitor onDecline={() => setDrop((d) => Math.min(3, d + 1))} />
        <Ticker
          clockRef={clockRef}
          kind={kind}
          speed={speed}
          playing={playing}
          at={shown}
          atRef={atRef}
          onTime={onTime}
        />
        <Director camera={camera} still={still} />
        <Redraw
          on={[
            remaining,
            after,
            status,
            penalised,
            camera,
            kind,
            shot,
            dew,
            shown,
            story?.scene,
          ].join()}
        />
        <Lights shadows={drop === 0} />
        <Stadium dew={dew} small={small} lightCrowd={drop >= 2} plain={drop >= 3} />
        <RopeClock remaining={remaining} after={after} status={status} still={still} />
        {penalised && <Gap />}
        <Fielders
          marked={camera === 'tactical' || camera === 'stadium' || camera === 'top'}
          clockRef={clockRef}
          kind={kind}
          penalised={penalised}
          still={still}
          frameRef={story?.frameRef}
        />
        {story?.split ? (
          <SplitView frameRef={story.frameRef} />
        ) : (
          <>
            <Bowler key={`bowler-${kind}`} clockRef={clockRef} kind={kind} />
            <Batters clockRef={clockRef} kind={kind} shot={shot} />
            <Ball clockRef={clockRef} kind={kind} shot={shot} dew={dew} />
          </>
        )}
        {(story?.paths === 'turn' || story?.paths === 'turn-both') && (
          <TurnPaths wet={story.paths === 'turn-both'} />
        )}
        {story?.paths === 'hit' && <HitPath frameRef={story.frameRef} />}
        {story?.paths === 'fan' && <FanPaths frameRef={story.frameRef} />}
      </Canvas>
    </div>
  )
}
