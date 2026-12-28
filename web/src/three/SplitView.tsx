import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, type RefObject } from 'react'
import * as THREE from 'three'
import { fitFov } from './cameras'
import { Bowler, bowlerPlace, type Clock } from './Players'
import type { StoryFrame } from './storyFrame'

const SIDES = [
  { kind: 'pace', layer: 1 },
  { kind: 'spin', layer: 2 },
] as const

/**
 * Two bowlers in one stadium, each on a layer that only its own camera sees. Each camera draws
 * half the canvas, so this costs about as much as one normal view.
 */
export function SplitView({ frameRef }: { frameRef: RefObject<StoryFrame> }) {
  const clocks = useMemo(
    () => ({ pace: { current: { time: 0 } }, spin: { current: { time: 0 } } }),
    [],
  ) as Record<'pace' | 'spin', RefObject<Clock>>
  const cameras = useMemo(
    () =>
      SIDES.map(({ layer }) => {
        const camera = new THREE.PerspectiveCamera(34, 1, 0.3, 600)
        camera.layers.enable(layer)
        return camera
      }),
    [],
  )

  // A priority above zero hands drawing over from React Three Fiber while this is mounted.
  useFrame(({ gl, scene, size }) => {
    const half = Math.floor(size.width / 2)
    gl.setScissorTest(true)
    SIDES.forEach(({ kind }, i) => {
      const camera = cameras[i]
      if (!camera) return
      const { z } = bowlerPlace(kind, frameRef.current[kind])
      camera.position.set(9, 1.7, z + 1.6)
      camera.lookAt(1.15, 1.05, z - 0.5)
      camera.aspect = half / size.height
      camera.fov = fitFov(27, camera.aspect, 0.85)
      camera.updateProjectionMatrix()
      gl.setViewport(i * half, 0, half, size.height)
      gl.setScissor(i * half, 0, half, size.height)
      gl.render(scene, camera)
    })
    gl.setScissorTest(false)
    gl.setViewport(0, 0, size.width, size.height)
  }, 1)

  return (
    <>
      <Clocks frameRef={frameRef} clocks={clocks} />
      {SIDES.map(({ kind, layer }) => (
        <Bowler key={kind} clockRef={clocks[kind]} kind={kind} layer={layer} />
      ))}
    </>
  )
}

function Clocks({
  frameRef,
  clocks,
}: {
  frameRef: RefObject<StoryFrame>
  clocks: Record<'pace' | 'spin', RefObject<Clock>>
}) {
  const { pace: paceRef, spin: spinRef } = clocks
  useEffect(() => {
    paceRef.current.time = frameRef.current.pace
    spinRef.current.time = frameRef.current.spin
  }, [frameRef, paceRef, spinRef])
  useFrame(() => {
    paceRef.current.time = frameRef.current.pace
    spinRef.current.time = frameRef.current.spin
  })
  return null
}
