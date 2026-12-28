export type CameraName =
  | 'middle'
  | 'review'
  | 'turn'
  | 'tactical'
  | 'stadium'
  | 'broadcast'
  | 'bowler'
  | 'side'
  | 'captain'
  | 'top'

export interface View {
  position: readonly [number, number, number]
  target: readonly [number, number, number]
  fov: number
}

export const CAMERAS: Record<CameraName, View & { label: string }> = {
  middle: { label: 'Middle', position: [-7.5, 4.2, 27], target: [0.4, 2.1, -4], fov: 42 },
  tactical: { label: 'Tactical', position: [0, 128, 92], target: [0, 0, 5], fov: 53 },
  stadium: { label: 'Stadium', position: [-10, 58, 80], target: [2, 0, 6], fov: 62 },
  broadcast: { label: 'Broadcast', position: [-1.5, 9.5, 46], target: [0, 1.4, 0], fov: 20 },
  review: { label: 'Review', position: [-11.4, 1.75, -19.4], target: [-15, 1.25, -24], fov: 40 },
  turn: { label: 'Turn', position: [0.1, 6.6, 3.4], target: [0, 0.1, -6.2], fov: 32 },
  bowler: { label: 'Bowler’s end', position: [-2.6, 2.1, 17], target: [0.3, 1.0, -8], fov: 38 },
  side: { label: 'Side-on', position: [-13, 1.8, 11], target: [1, 1.25, 10.2], fov: 30 },
  captain: { label: 'Captain', position: [-13.5, 1.8, 3], target: [2, 1.5, 1.8], fov: 62 },
  top: { label: 'Top-down', position: [0, 176, 0.1], target: [0, 0, 0], fov: 50 },
}

/** Narrow screens see less sideways, so widen the lens to keep the subject in frame. */
export function fitFov(fov: number, aspect: number, reference = 1.25): number {
  if (aspect >= reference) return fov
  const half = Math.tan((fov * Math.PI) / 360) * (reference / aspect)
  return Math.min(100, (Math.atan(half) * 360) / Math.PI)
}
