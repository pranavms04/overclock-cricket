import { useLoader } from '@react-three/fiber'
import { Suspense, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { STUMPS_Z } from './delivery'

const photo = (name: string) => `${import.meta.env.BASE_URL}photos/${name}.webp`

export const BOUNDARY = 70
const STAND_RADIUS = 92
/** Two mirrored copies of the photo go once round the ground at its natural shape. */
const STAND_HEIGHT = (Math.PI * STAND_RADIUS * 750) / 4096

function useTextures(names: readonly string[]) {
  return useLoader(THREE.TextureLoader, names.map(photo))
}

/** Real stands and crowd, wrapped round the ground. Unlit, because the photo has its own light. */
function Stands({ small }: { small: boolean }) {
  const [source] = useTextures([small ? 'stands-small' : 'stands'])
  const map = useMemo(() => {
    const t = source?.clone() ?? new THREE.Texture()
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = THREE.MirroredRepeatWrapping
    t.repeat.x = 2
    // Puts the big lit stand, not the join, behind the batter.
    t.offset.x = 0.62
    t.anisotropy = 4
    return t
  }, [source])
  useEffect(() => () => map.dispose(), [map])
  return (
    <group>
      <mesh position-y={STAND_HEIGHT / 2 + 1.1} renderOrder={-1}>
        <cylinderGeometry args={[STAND_RADIUS, STAND_RADIUS, STAND_HEIGHT, 96, 1, true]} />
        <meshBasicMaterial
          map={map}
          side={THREE.BackSide}
          transparent
          depthWrite={false}
          toneMapped={false}
          color="#d8d8dc"
        />
      </mesh>
      {/* Plain perimeter wall hides where the photo meets the turf. */}
      <mesh position-y={0.65}>
        <cylinderGeometry args={[78, 78, 1.3, 96, 1, true]} />
        <meshStandardMaterial color="#0d1722" side={THREE.BackSide} roughness={0.7} />
      </mesh>
      <mesh position-y={1.3} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[78, STAND_RADIUS, 96]} />
        <meshBasicMaterial color="#10161f" />
      </mesh>
    </group>
  )
}

function Sky() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        // Matches the top edge of the stands photo, darkening overhead.
        fragmentShader: `varying vec3 p; void main(){ float h = normalize(p).y; vec3 c = mix(vec3(.118,.108,.2), vec3(.03,.045,.085), smoothstep(.1,.75,h)); gl_FragColor = vec4(c,1.); }`,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh material={material} renderOrder={-2}>
      <sphereGeometry args={[400, 32, 16]} />
    </mesh>
  )
}

const BUMPY = new THREE.Vector2(0.55, 0.55)
const FLAT = new THREE.Vector2(0, 0)

/** Photographic grass grain, recoloured to a mown outfield. Dew adds gloss and a pale sheen. */
function Turf({ dew, plain }: { dew: number; plain: boolean }) {
  const [grain, normal] = useTextures(['grass-diff', 'grass-nor_gl'])
  const material = useMemo(() => {
    const u = { uDew: { value: 0 }, uGloss: { value: 1 } }
    const tile = (t: THREE.Texture | undefined, srgb: boolean) => {
      const c = t?.clone() ?? new THREE.Texture()
      c.wrapS = c.wrapT = THREE.RepeatWrapping
      c.repeat.set(46, 46)
      c.anisotropy = 8
      if (srgb) c.colorSpace = THREE.SRGBColorSpace
      return c
    }
    const m = new THREE.MeshStandardMaterial({
      map: tile(grain, true),
      normalMap: tile(normal, false),
      roughness: 0.95,
    })
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xy;')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vGround;\nuniform float uDew;\nuniform float uGloss;',
        )
        .replace(
          '#include <map_fragment>',
          `// Two scales of the same photo hide the tiling.
          float near = dot(texture2D(map, vMapUv).rgb, vec3(.3,.6,.1));
          float far = dot(texture2D(map, vMapUv * .137).rgb, vec3(.3,.6,.1));
          float grain = mix(near, far, .4) / .24;
          vec2 q = vGround;
          float band = smoothstep(-.12, .12, sin(q.y * .5236)) ;
          float cross_ = smoothstep(-.12, .12, sin(q.x * .5236));
          float mow = mix(.8, 1.12, band * .7 + cross_ * .3);
          vec3 green = mix(vec3(.022,.085,.018), vec3(.05,.145,.03), clamp(grain * .55, 0., 1.));
          float square_ = smoothstep(13.5, 12.5, abs(q.x)) * smoothstep(14.5, 13.5, abs(q.y));
          green = mix(green, vec3(.085,.155,.04) * (.6 + grain * .4), square_ * .55);
          float edge = smoothstep(${BOUNDARY}.2, ${BOUNDARY + 1}., length(q));
          diffuseColor.rgb = green * mow * (.55 + grain * .45) * mix(1., .5, edge);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12,.2,.17), uDew * .3);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = mix(roughness, .34 + grain * .1, uDew * uGloss);',
        )
    }
    m.userData.uniforms = u
    return m
  }, [grain, normal])
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh rotation-x={-Math.PI / 2} receiveShadow>
      <primitive
        object={material}
        attach="material"
        userData-uniforms-uDew-value={dew}
        userData-uniforms-uGloss-value={plain ? 0 : 1}
        normalScale={plain ? FLAT : BUMPY}
      />
      <circleGeometry args={[78, 96]} />
    </mesh>
  )
}

function Pitch() {
  const [soil, normal] = useTextures(['pitch-diff', 'pitch-nor_gl'])
  const material = useMemo(() => {
    const tile = (t: THREE.Texture | undefined) => {
      const c = t?.clone() ?? new THREE.Texture()
      c.wrapS = c.wrapT = THREE.RepeatWrapping
      c.repeat.set(2, 13)
      c.anisotropy = 8
      return c
    }
    const map = tile(soil)
    map.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.MeshStandardMaterial({
      map,
      normalMap: tile(normal),
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.92,
      transparent: true,
    })
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vPitch;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPitch = uv;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vPitch;')
        .replace(
          '#include <map_fragment>',
          `float soil = dot(texture2D(map, vMapUv).rgb, vec3(.33)) / .13;
          float worn = smoothstep(.5, .1, abs(vPitch.y - .5) * -1. + .5);
          diffuseColor.rgb = mix(vec3(.5,.42,.26), vec3(.4,.32,.2), worn * .6) * (.72 + soil * .28);
          vec2 rim = smoothstep(vec2(0.), vec2(.06, .012), vPitch) * smoothstep(vec2(0.), vec2(.06, .012), 1. - vPitch);
          diffuseColor.a = rim.x * rim.y;`,
        )
    }
    return m
  }, [soil, normal])
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.012} receiveShadow material={material}>
      <planeGeometry args={[3.05, 22.6]} />
    </mesh>
  )
}

/** Crease markings, as [x, z, width, length] in metres. */
const LINES = [1, -1].flatMap((s) => [
  [0, s * STUMPS_Z, 2.64, 0.05],
  [0, s * (STUMPS_Z - 1.22), 3.66, 0.05],
  [1.32, s * (STUMPS_Z - 0.1), 0.05, 2.44],
  [-1.32, s * (STUMPS_Z - 0.1), 0.05, 2.44],
])

function Markings() {
  // Small white discs mark the 30-yard circle, as on a real ground.
  const discs = useMemo(() => {
    const m = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.03, 12),
      new THREE.MeshStandardMaterial({
        color: '#f4f1e6',
        emissive: '#f4f1e6',
        emissiveIntensity: 0.25,
      }),
      64,
    )
    const at = new THREE.Matrix4()
    const straight = STUMPS_Z * 2
    const arc = Math.PI * 27.43
    for (let i = 0; i < 64; i++) {
      let d = (i / 64) * 2 * (straight + arc)
      const flip = d >= straight + arc ? -1 : 1
      if (flip < 0) d -= straight + arc
      const a = (d - straight) / 27.43
      const [x, z] =
        d < straight
          ? [27.43, STUMPS_Z - d]
          : [27.43 * Math.cos(a), -STUMPS_Z - 27.43 * Math.sin(a)]
      m.setMatrixAt(i, at.makeTranslation(x * flip, 0.02, z * flip))
    }
    return m
  }, [])
  return (
    <group>
      <primitive object={discs} />
      {LINES.map(([x = 0, z = 0, w, l], i) => (
        <mesh key={i} position={[x, 0.02, z]} rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[w, l]} />
          <meshStandardMaterial color="#f4f1e6" roughness={0.9} />
        </mesh>
      ))}
      {[STUMPS_Z, -STUMPS_Z].map((z) => (
        <group key={z} position-z={z}>
          {[-0.095, 0, 0.095].map((x) => (
            <mesh key={x} position={[x, 0.355, 0]} castShadow>
              <cylinderGeometry args={[0.018, 0.018, 0.71, 10]} />
              <meshStandardMaterial color="#e0c792" roughness={0.5} />
            </mesh>
          ))}
          {[-0.048, 0.048].map((x) => (
            <mesh key={x} position={[x, 0.722, 0]} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[0.008, 0.008, 0.1, 8]} />
              <meshStandardMaterial color="#e0c792" />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

const TOWERS = [40, 140, 220, 320].map((d) => (d * Math.PI) / 180)

function Towers() {
  const { lamps, halo } = useMemo(() => {
    const draw = (size: number, paint: (c: CanvasRenderingContext2D) => void) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const c = canvas.getContext('2d')
      if (c) paint(c)
      const t = new THREE.CanvasTexture(canvas)
      t.colorSpace = THREE.SRGBColorSpace
      return t
    }
    return {
      lamps: draw(256, (c) => {
        c.fillStyle = '#23292e'
        c.fillRect(0, 0, 256, 256)
        for (let y = 0; y < 6; y++)
          for (let x = 0; x < 8; x++) {
            const g = c.createRadialGradient(
              16 + x * 32,
              21 + y * 43,
              2,
              16 + x * 32,
              21 + y * 43,
              17,
            )
            g.addColorStop(0, '#fff')
            g.addColorStop(0.55, '#fffbe9')
            g.addColorStop(1, 'rgba(255,240,200,0)')
            c.fillStyle = g
            c.fillRect(x * 32, y * 43, 32, 43)
          }
      }),
      halo: draw(128, (c) => {
        const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
        g.addColorStop(0, 'rgba(255,250,235,.75)')
        g.addColorStop(0.18, 'rgba(240,238,250,.26)')
        g.addColorStop(1, 'rgba(200,205,255,0)')
        c.fillStyle = g
        c.fillRect(0, 0, 128, 128)
      }),
    }
  }, [])
  useEffect(
    () => () => {
      lamps.dispose()
      halo.dispose()
    },
    [lamps, halo],
  )
  return TOWERS.map((a) => (
    <group key={a} position={[Math.sin(a) * 90, 0, Math.cos(a) * 90]} rotation-y={a + Math.PI}>
      <mesh position-y={27}>
        <cylinderGeometry args={[0.45, 0.8, 54, 10]} />
        <meshStandardMaterial color="#59636b" />
      </mesh>
      <mesh position={[0, 56, 0.6]} rotation-x={0.42}>
        <planeGeometry args={[12, 8]} />
        <meshBasicMaterial map={lamps} toneMapped={false} />
      </mesh>
      <sprite position={[0, 56, 1.5]} scale={34}>
        <spriteMaterial
          map={halo}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
    </group>
  ))
}

interface StadiumProps {
  dew: number
  /** Phones start with the smaller crowd photo. */
  small: boolean
  lightCrowd: boolean
  /** Matt turf. The pale sheen of dew stays, because it carries information. */
  plain: boolean
}

export function Stadium({ dew, small, lightCrowd, plain }: StadiumProps) {
  return (
    <>
      <Sky />
      {/* The photo already on show stays up while a lighter one loads. */}
      <Suspense fallback={lightCrowd ? <Stands small={small} /> : null}>
        <Stands small={small || lightCrowd} />
      </Suspense>
      <Turf dew={dew} plain={plain} />
      <Pitch />
      <Markings />
      <Towers />
    </>
  )
}
