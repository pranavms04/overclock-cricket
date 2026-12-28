import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { ClockStatus } from '../domain/clock'
import { BOUNDARY } from './Stadium'

const COLOR: Record<ClockStatus, string> = { safe: '#f4f1e6', tight: '#ffb627', late: '#d6404a' }

const VERTEX = `varying vec3 vP; void main(){ vP = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP,1.); }`

/** Burns clockwise from behind the batter, exactly like the 2D ring. */
const FRAGMENT = `
varying vec3 vP;
uniform float uRemaining, uLate, uGlow, uAfter;
uniform vec3 uColor;
void main(){
  float turn = fract(atan(vP.x, -vP.z) / 6.2831853);
  float burnt = 1. - uRemaining;
  float lit = max(uLate, step(burnt, turn) * step(.0005, uRemaining));
  // Dashes mark the stretch the previewed over would burn.
  float going = (1. - uLate) * step(burnt, turn) * step(turn, 1. - uAfter);
  lit *= 1. - going * step(.5, fract(turn * 180.));
  float ember = (1. - uLate) * exp(-abs(turn - burnt) * 260.) * step(.0005, uRemaining) * step(.0005, burnt);
  float falloff = exp(-abs(length(vP.xz) - ${BOUNDARY}.) * .75);
  if (uGlow > .5) { gl_FragColor = vec4(uColor, (lit * .42 + ember * .5) * falloff); }
  else { gl_FragColor = vec4(mix(vec3(.035,.05,.07), uColor, lit) + ember * uColor * .6, 1.); }
  #include <colorspace_fragment>
}`

interface RopeClockProps {
  remaining: number
  /** Rope left after the over being previewed. */
  after?: number
  status: ClockStatus
  still: boolean
}

export function RopeClock({ remaining, after = remaining, status, still }: RopeClockProps) {
  const [rope, glow] = useMemo(() => {
    const uniforms = {
      uRemaining: { value: 1 },
      uLate: { value: 0 },
      uAfter: { value: 1 },
      uColor: { value: new THREE.Color() },
    }
    const make = (isGlow: boolean) =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { ...uniforms, uGlow: { value: isGlow ? 1 : 0 } },
        transparent: isGlow,
        depthWrite: !isGlow,
        blending: isGlow ? THREE.AdditiveBlending : THREE.NormalBlending,
      })
    return [make(false), make(true)] as const
  }, [])
  useEffect(
    () => () => {
      rope.dispose()
      glow.dispose()
    },
    [rope, glow],
  )
  const target = useMemo(() => new THREE.Color(COLOR[status]), [status])

  useFrame((_, dt) => {
    const k = still ? 1 : 1 - Math.exp(-dt * 7)
    for (const m of [rope, glow]) {
      const u = m.uniforms as Record<'uRemaining' | 'uLate' | 'uAfter' | 'uColor', THREE.IUniform>
      u.uRemaining.value += (remaining - u.uRemaining.value) * k
      // Zero-length while nothing is previewed, even as the rope eases to a new value.
      u.uAfter.value = after < remaining ? after : 1
      u.uLate.value = status === 'late' ? 1 : 0
      ;(u.uColor.value as THREE.Color).lerp(target, k)
    }
  })

  return (
    <group>
      <mesh material={rope} rotation-x={Math.PI / 2} position-y={0.28}>
        <torusGeometry args={[BOUNDARY, 0.42, 10, 220]} />
      </mesh>
      <mesh material={glow} rotation-x={-Math.PI / 2} position-y={0.04}>
        <ringGeometry args={[BOUNDARY - 6, BOUNDARY + 6, 160]} />
      </mesh>
    </group>
  )
}
