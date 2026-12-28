import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Pose, Vec3 } from './pose'

/**
 * A cricketer as one skinned mesh: smooth tubes for limbs and torso, bent by a small
 * skeleton. Built in code, faceless, in invented colours. One draw call per player.
 */
export type Kit = 'fielding' | 'batting' | 'keeping'

const THIGH = 0.45
const SHIN = 0.43
const ANKLE = 0.08
const HIP = THIGH + SHIN + ANKLE
const UPPER_ARM = 0.29
const FOREARM = 0.27
const SHOULDER_Y = 0.49
const HIP_X = 0.095
const SHOULDER_X = 0.195

/** Bone order. Right-hand limbs sit at -x because players face +z. */
const BONE = {
  hips: 0,
  chest: 1,
  head: 2,
  rThigh: 3,
  rShin: 4,
  rFoot: 5,
  lThigh: 6,
  lShin: 7,
  lFoot: 8,
  rArm: 9,
  rFore: 10,
  lArm: 11,
  lFore: 12,
} as const

const KITS: Record<Kit, { shirt: string; trim: string; trousers: string; cap: string }> = {
  fielding: { shirt: '#3f7fb5', trim: '#e8e4d6', trousers: '#1c3350', cap: '#1c3350' },
  batting: { shirt: '#e6dfcc', trim: '#2f5d57', trousers: '#d9d2be', cap: '#2f5d57' },
  keeping: { shirt: '#3f7fb5', trim: '#e8e4d6', trousers: '#1c3350', cap: '#1c3350' },
}
const SKIN = ['#8d5a3b', '#6b412a', '#c08a64', '#a8714d'] as const

interface Ring {
  y: number
  rx: number
  rz: number
  x?: number
  z?: number
  color: string
  /** Main bone, and optionally a second with its share. */
  bone: number
  other?: number
  share?: number
}

const SIDES = 18

/** Lofts a closed tube through elliptical rings, bottom to top or top to bottom. */
function loft(rings: Ring[], fold = 0): THREE.BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const wgt: number[] = []
  const tri: number[] = []
  const c = new THREE.Color()
  rings.forEach((r, i) => {
    c.set(r.color)
    for (let s = 0; s <= SIDES; s++) {
      const a = (s / SIDES) * Math.PI * 2
      // Slight uneven radius reads as cloth folds under hard floodlight.
      const crease = 1 + fold * Math.sin(a * 3 + i * 1.9) * Math.sin(i * 2.3 + a)
      pos.push(
        (r.x ?? 0) + Math.cos(a) * r.rx * crease,
        r.y,
        (r.z ?? 0) + Math.sin(a) * r.rz * crease,
      )
      col.push(c.r, c.g, c.b)
      idx.push(r.bone, r.other ?? 0, 0, 0)
      wgt.push(1 - (r.share ?? 0), r.share ?? 0, 0, 0)
    }
  })
  const row = SIDES + 1
  for (let i = 0; i < rings.length - 1; i++)
    for (let s = 0; s < SIDES; s++) {
      const a = i * row + s
      const b = a + row
      const up = (rings[i + 1]?.y ?? 0) > (rings[i]?.y ?? 0)
      if (up) tri.push(a, b, a + 1, b, b + 1, a + 1)
      else tri.push(a, a + 1, b, b, a + 1, b + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4))
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4))
  g.setIndex(tri)
  g.computeVertexNormals()
  return g
}

/** A stock shape stuck rigidly to one bone. */
function solid(source: THREE.BufferGeometry, color: string, bone: number): THREE.BufferGeometry {
  const g = source.index ? source : source.clone()
  g.deleteAttribute('uv')
  const n = g.getAttribute('position').count
  const c = new THREE.Color(color)
  g.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3),
  )
  g.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(Array.from({ length: n }, () => [bone, 0, 0, 0]).flat(), 4),
  )
  g.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4),
  )
  if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i))
  return g
}

function ball(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  return new THREE.SphereGeometry(1, 18, 14).scale(rx, ry, rz).translate(x, y, z)
}

function build(kit: Kit, skin: string): THREE.BufferGeometry {
  const { shirt, trim, trousers, cap } = KITS[kit]
  const parts: THREE.BufferGeometry[] = []
  const add = (...g: THREE.BufferGeometry[]) => parts.push(...g)
  const padded = kit !== 'fielding'

  // Torso, waist to collar.
  const T = HIP
  add(
    loft(
      [
        { y: T - 0.12, rx: 0.02, rz: 0.02, color: trousers, bone: 0 },
        { y: T - 0.1, rx: 0.13, rz: 0.1, color: trousers, bone: 0 },
        { y: T - 0.02, rx: 0.172, rz: 0.125, color: trousers, bone: 0 },
        { y: T + 0.045, rx: 0.165, rz: 0.12, color: trousers, bone: 0, other: 1, share: 0.15 },
        { y: T + 0.05, rx: 0.176, rz: 0.13, color: trim, bone: 0, other: 1, share: 0.2 },
        { y: T + 0.075, rx: 0.176, rz: 0.13, color: trim, bone: 0, other: 1, share: 0.3 },
        { y: T + 0.08, rx: 0.176, rz: 0.13, color: shirt, bone: 0, other: 1, share: 0.35 },
        { y: T + 0.16, rx: 0.17, rz: 0.125, color: shirt, bone: 1, other: 0, share: 0.35 },
        { y: T + 0.25, rx: 0.178, rz: 0.128, color: shirt, bone: 1, other: 0, share: 0.08 },
        { y: T + 0.35, rx: 0.195, rz: 0.135, color: shirt, bone: 1 },
        { y: T + 0.43, rx: 0.2, rz: 0.13, color: shirt, bone: 1 },
        { y: T + 0.49, rx: 0.18, rz: 0.112, color: shirt, bone: 1 },
        { y: T + 0.535, rx: 0.115, rz: 0.088, color: shirt, bone: 1 },
        { y: T + 0.55, rx: 0.074, rz: 0.074, color: trim, bone: 1 },
        { y: T + 0.575, rx: 0.068, rz: 0.07, color: trim, bone: 1 },
        { y: T + 0.578, rx: 0.055, rz: 0.058, color: skin, bone: 1 },
        { y: T + 0.66, rx: 0.052, rz: 0.056, z: 0.01, color: skin, bone: 2 },
      ],
      0.02,
    ),
  )

  // Head: smooth and faceless.
  const headY = T + 0.755
  add(solid(ball(0, headY, 0.018, 0.077, 0.112, 0.094), skin, 2))
  add(solid(ball(0, headY - 0.05, 0.034, 0.058, 0.065, 0.066), skin, 2))
  if (kit === 'fielding' || kit === 'keeping') {
    add(
      solid(
        new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)
          .scale(0.088, 0.1, 0.106)
          .translate(0, headY + 0.028, 0.012),
        cap,
        2,
      ),
    )
    add(solid(ball(0, headY + 0.03, 0.125, 0.07, 0.008, 0.068), cap, 2))
  } else {
    add(
      solid(
        new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6)
          .scale(0.108, 0.125, 0.127)
          .translate(0, headY + 0.018, 0.008),
        cap,
        2,
      ),
    )
    add(solid(ball(0, headY + 0.03, 0.14, 0.082, 0.01, 0.06), cap, 2))
    for (let i = 0; i < 5; i++)
      add(
        solid(
          new THREE.TorusGeometry(0.098, 0.0045, 6, 18, Math.PI)
            .rotateX(Math.PI / 2)
            .scale(1, 1, 1.2)
            .translate(0, headY - 0.012 - i * 0.026, 0.035),
          '#9aa3a8',
          2,
        ),
      )
  }

  for (const side of [-1, 1] as const) {
    const right = side === -1
    const thigh = right ? BONE.rThigh : BONE.lThigh
    const shin = right ? BONE.rShin : BONE.lShin
    const foot = right ? BONE.rFoot : BONE.lFoot
    const arm = right ? BONE.rArm : BONE.lArm
    const fore = right ? BONE.rFore : BONE.lFore
    const x = side * HIP_X
    const knee = HIP - THIGH
    add(
      loft(
        [
          { y: HIP + 0.05, x: x * 0.8, rx: 0.06, rz: 0.08, color: trousers, bone: 0 },
          {
            y: HIP - 0.02,
            x,
            rx: 0.09,
            rz: 0.108,
            color: trousers,
            bone: 0,
            other: thigh,
            share: 0.45,
          },
          {
            y: HIP - 0.11,
            x,
            rx: 0.088,
            rz: 0.1,
            color: trousers,
            bone: thigh,
            other: 0,
            share: 0.1,
          },
          { y: knee + 0.18, x, rx: 0.078, rz: 0.088, color: trousers, bone: thigh },
          {
            y: knee + 0.07,
            x,
            rx: 0.066,
            rz: 0.074,
            color: trousers,
            bone: thigh,
            other: shin,
            share: 0.12,
          },
          {
            y: knee,
            x,
            z: 0.006,
            rx: 0.062,
            rz: 0.069,
            color: trousers,
            bone: thigh,
            other: shin,
            share: 0.5,
          },
          {
            y: knee - 0.07,
            x,
            rx: 0.061,
            rz: 0.068,
            color: trousers,
            bone: shin,
            other: thigh,
            share: 0.12,
          },
          { y: knee - 0.16, x, z: -0.012, rx: 0.062, rz: 0.069, color: trousers, bone: shin },
          { y: knee - 0.3, x, z: -0.004, rx: 0.056, rz: 0.06, color: trousers, bone: shin },
          { y: ANKLE + 0.015, x, rx: 0.058, rz: 0.066, color: trousers, bone: shin },
          { y: ANKLE, x, rx: 0.04, rz: 0.045, color: trousers, bone: shin },
        ],
        0.03,
      ),
    )
    // Shoe: heel to toe, white sole.
    add(solid(ball(x, 0.045, 0.045, 0.046, 0.042, 0.135), '#eceae2', foot))
    add(solid(ball(x, 0.016, 0.05, 0.05, 0.016, 0.145), '#c9c6bb', foot))
    add(solid(ball(x, 0.07, -0.012, 0.042, 0.045, 0.06), '#eceae2', foot))
    if (padded) {
      // Batting pad: a curved shield over shin and knee.
      add(solid(ball(x, ANKLE + 0.22, 0.045, 0.082, 0.24, 0.062), '#f4f2ea', shin))
      add(solid(ball(x, knee + 0.02, 0.055, 0.084, 0.085, 0.062), '#f4f2ea', shin))
      add(solid(ball(x, knee + 0.12, 0.05, 0.078, 0.085, 0.05), '#f4f2ea', thigh))
    }

    const ax = side * SHOULDER_X
    const sy = HIP + SHOULDER_Y
    const elbow = sy - UPPER_ARM
    const wrist = elbow - FOREARM
    add(
      loft(
        [
          { y: sy + 0.045, x: ax * 0.86, rx: 0.05, rz: 0.06, color: shirt, bone: 1 },
          {
            y: sy + 0.01,
            x: ax,
            rx: 0.066,
            rz: 0.074,
            color: shirt,
            bone: 1,
            other: arm,
            share: 0.55,
          },
          { y: sy - 0.07, x: ax, rx: 0.062, rz: 0.068, color: shirt, bone: arm },
          { y: sy - 0.17, x: ax, rx: 0.06, rz: 0.066, color: shirt, bone: arm },
          { y: sy - 0.172, x: ax, rx: 0.062, rz: 0.068, color: trim, bone: arm },
          { y: sy - 0.2, x: ax, rx: 0.062, rz: 0.068, color: trim, bone: arm },
          { y: sy - 0.202, x: ax, rx: 0.042, rz: 0.045, color: skin, bone: arm },
          {
            y: elbow + 0.04,
            x: ax,
            rx: 0.04,
            rz: 0.041,
            color: skin,
            bone: arm,
            other: fore,
            share: 0.15,
          },
          { y: elbow, x: ax, rx: 0.039, rz: 0.04, color: skin, bone: arm, other: fore, share: 0.5 },
          { y: elbow - 0.06, x: ax, rx: 0.042, rz: 0.042, color: skin, bone: fore },
          { y: wrist + 0.07, x: ax, rx: 0.033, rz: 0.034, color: skin, bone: fore },
          { y: wrist, x: ax, rx: 0.026, rz: 0.03, color: skin, bone: fore },
        ],
        0.02,
      ),
    )
    if (padded) {
      const glove = kit === 'keeping' ? '#d8cfa8' : '#f4f2ea'
      const big = kit === 'keeping' ? 1.35 : 1
      add(solid(ball(ax, wrist - 0.055, 0.01, 0.046 * big, 0.078 * big, 0.054 * big), glove, fore))
      add(solid(ball(ax, wrist + 0.03, 0, 0.044, 0.05, 0.047), glove, fore))
    } else {
      add(solid(ball(ax, wrist - 0.045, 0.004, 0.022, 0.052, 0.038), skin, fore))
      add(solid(ball(ax, wrist - 0.095, 0.012, 0.018, 0.045, 0.032), skin, fore))
      add(solid(ball(ax - side * 0.018, wrist - 0.05, 0.036, 0.013, 0.036, 0.013), skin, fore))
    }
  }
  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  merged.computeBoundingSphere()
  return merged
}

const cache = new Map<string, THREE.BufferGeometry>()
export function playerGeometry(kit: Kit, tone: number): THREE.BufferGeometry {
  const skin = SKIN[tone % SKIN.length] ?? SKIN[0]
  const key = `${kit}-${skin}`
  let g = cache.get(key)
  if (!g) cache.set(key, (g = build(kit, skin)))
  return g
}

const rad = THREE.MathUtils.degToRad

/** Skeleton plus the maths that puts a Pose onto it. */
export class Rig {
  readonly root = new THREE.Group()
  readonly mesh: THREE.SkinnedMesh
  readonly bones: THREE.Bone[]
  readonly rightHand = new THREE.Object3D()

  constructor(kit: Kit, tone: number, material: THREE.Material) {
    const at = (x: number, y: number, z = 0) => {
      const b = new THREE.Bone()
      b.position.set(x, y, z)
      return b
    }
    const hips = at(0, HIP)
    const chest = at(0, 0.06)
    const head = at(0, 0.56)
    const leg = (side: number) => {
      const t = at(side * HIP_X, 0)
      const s = at(0, -THIGH)
      const f = at(0, -SHIN)
      t.add(s)
      s.add(f)
      hips.add(t)
      return [t, s, f] as const
    }
    const armOf = (side: number) => {
      const a = at(side * SHOULDER_X, SHOULDER_Y - 0.06)
      const f = at(0, -UPPER_ARM)
      a.add(f)
      chest.add(a)
      return [a, f] as const
    }
    hips.add(chest)
    chest.add(head)
    this.bones = [hips, chest, head, ...leg(-1), ...leg(1), ...armOf(-1), ...armOf(1)]
    this.rightHand.position.set(0, -FOREARM - 0.1, 0.03)
    this.bones[BONE.rFore]?.add(this.rightHand)

    this.mesh = new THREE.SkinnedMesh(playerGeometry(kit, tone), material)
    this.mesh.add(hips)
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
    this.root.add(this.mesh)
    this.root.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton(this.bones))
  }

  private bone(name: keyof typeof BONE): THREE.Bone {
    const b = this.bones[BONE[name]]
    if (!b) throw new Error(`missing bone ${name}`)
    return b
  }

  apply(p: Pose): void {
    this.bone('hips').rotation.set(0, rad(p.turn + p.twist * 0.3), 0)
    this.bone('chest').rotation.set(rad(p.lean), rad(p.twist * 0.7), rad(p.side))
    this.bone('head').rotation.set(rad(p.headPitch), rad(p.headTurn), 0)
    for (const s of ['r', 'l'] as const) {
      const sign = s === 'r' ? -1 : 1
      const hip = p[`${s}Hip`]
      const knee = p[`${s}Knee`]
      this.bone(`${s}Thigh`).rotation.set(rad(-hip), 0, rad(sign * p[`${s}HipOut`]))
      this.bone(`${s}Shin`).rotation.set(rad(knee), 0, 0)
      // Planted feet stay flat; trailing feet point down a little.
      this.bone(`${s}Foot`).rotation.set(
        rad(THREE.MathUtils.clamp(hip - knee, -20, 24) + Math.max(0, knee - 45) * 0.35),
        0,
        rad(-sign * p[`${s}HipOut`]),
      )
      this.bone(`${s}Arm`).rotation.set(rad(-p[`${s}Shoulder`]), 0, rad(sign * p[`${s}ArmOut`]))
      this.bone(`${s}Fore`).rotation.set(rad(-p[`${s}Elbow`]), 0, 0)
    }
    this.bone('hips').position.y = footReach(p) + ANKLE + p.air
  }

  /**
   * Bends one arm so its hand meets `target`, given in the player's own space. `elbow` is the
   * direction the elbow points; by default it hangs.
   */
  reach(side: 'r' | 'l', target: THREE.Vector3, elbow?: THREE.Vector3): void {
    this.mesh.updateWorldMatrix(true, true)
    const arm = this.bone(`${side}Arm`)
    const chest = this.bone('chest')
    const t = chest.worldToLocal(this.root.localToWorld(target.clone())).sub(arm.position)
    const lower = FOREARM + 0.06
    const d = THREE.MathUtils.clamp(t.length(), 0.12, UPPER_ARM + lower - 0.002)
    const dir = t.normalize()
    const inner = Math.acos((UPPER_ARM ** 2 + d ** 2 - lower ** 2) / (2 * UPPER_ARM * d))
    const bend =
      Math.PI - Math.acos((UPPER_ARM ** 2 + lower ** 2 - d ** 2) / (2 * UPPER_ARM * lower))
    // Elbows fall down, outwards and slightly behind.
    const pole = elbow?.clone() ?? new THREE.Vector3(side === 'r' ? -0.7 : 0.7, -1, -0.35)
    pole.addScaledVector(dir, -pole.dot(dir)).normalize()
    const upper = dir.clone().multiplyScalar(Math.cos(inner)).addScaledVector(pole, Math.sin(inner))
    const hinge = dir.clone().addScaledVector(upper, -dir.dot(upper)).normalize()
    const y = upper.clone().negate()
    arm.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(y.clone().cross(hinge), y, hinge),
    )
    this.bone(`${side}Fore`).rotation.set(-bend, 0, 0)
  }
}

/** Hip height above the ankle of whichever leg reaches lower. */
function footReach(p: Pose): number {
  const reach = (hip: number, knee: number, out: number) =>
    (THIGH * Math.cos(rad(hip)) + SHIN * Math.cos(rad(hip - knee))) * Math.cos(rad(out))
  return Math.max(reach(p.rHip, p.rKnee, p.rHipOut), reach(p.lHip, p.lKnee, p.lHipOut))
}

/** Bat with the grip at the origin and the blade along -y. */
export function makeBat(): THREE.Group {
  const g = new THREE.Group()
  const willow = new THREE.MeshStandardMaterial({ color: '#d9bd8b', roughness: 0.55 })
  const grip = new THREE.MeshStandardMaterial({ color: '#23323d', roughness: 0.9 })
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.55, 0.036, 1, 1, 1), willow)
  blade.position.y = -0.45
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.5, 4), willow)
  spine.position.set(0, -0.45, -0.014)
  spine.scale.set(1.25, 1, 0.7)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.018, 0.3, 10), grip)
  handle.position.y = -0.04
  g.add(blade, spine, handle)
  g.traverse((o) => (o.castShadow = true))
  return g
}

export function aimBat(bat: THREE.Object3D, hands: Vec3, blade: Vec3): void {
  bat.position.set(...hands)
  const y = new THREE.Vector3(...blade).normalize().negate()
  // The face looks towards the bowler (+x) as far as the blade direction allows.
  const z = new THREE.Vector3(1, 0, 0)
  z.addScaledVector(y, -z.dot(y))
  if (z.lengthSq() < 0.02) z.set(0, 0, 1).addScaledVector(y, -y.z)
  z.normalize()
  bat.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z))
}
