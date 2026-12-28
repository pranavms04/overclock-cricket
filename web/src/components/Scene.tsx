import { Component, lazy, Suspense, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { GroundSceneProps } from '../three/GroundScene'
import { CAMERAS, type CameraName } from '../three/cameras'
import { Ground2D } from './Ground2D'

const GroundScene = lazy(() => import('../three/GroundScene'))

/** Enough to explore with; the lab offers every camera. */
const VIEWS: readonly CameraName[] = ['middle', 'stadium', 'broadcast', 'captain']

let webgl: boolean | undefined
function hasWebGL(): boolean {
  if (webgl === undefined) {
    const context = document.createElement('canvas').getContext('webgl2')
    webgl = context !== null
    context?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return webgl
}

const motionQuery = '(prefers-reduced-motion: reduce)'
export const useReducedMotion = () =>
  useSyncExternalStore(
    (notify) => {
      const q = window.matchMedia(motionQuery)
      q.addEventListener('change', notify)
      return () => q.removeEventListener('change', notify)
    },
    () => window.matchMedia(motionQuery).matches,
  )

class Fallback extends Component<{ to: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? this.props.to : this.props.children
  }
}

interface SceneProps extends Omit<GroundSceneProps, 'camera' | 'still'> {
  /** Describes the scene for people who cannot see it; used by both versions. */
  label: string
  initialCamera?: CameraName
  /** Views offered as buttons. */
  views?: readonly CameraName[]
  /** Eases to this view on a penalty, until the visitor picks a view themselves. */
  penaltyCamera?: CameraName
  /** Lets a page own the camera, as the lab does. */
  camera?: CameraName
  /** Replaces the standard 2D plan when a scene needs a different drawing. */
  plan?: ReactNode
}

/** The 3D ground, with the 2D plan while it loads, without WebGL, or on request. */
export function Scene({
  label,
  initialCamera = 'middle',
  penaltyCamera,
  camera,
  views = VIEWS,
  plan: customPlan,
  ...scene
}: SceneProps) {
  const [chosen, setChosen] = useState<CameraName | null>(null)
  const [flat, setFlat] = useState(() => !hasWebGL())
  const view = camera ?? chosen ?? ((scene.penalised && penaltyCamera) || initialCamera)
  const still = useReducedMotion()
  const plan = customPlan ?? (
    <div className="absolute inset-0 flex items-center justify-center p-4">
      <Ground2D
        className="h-full max-h-full w-full"
        label={label}
        remaining={scene.remaining}
        after={scene.after}
        status={scene.status}
        penalised={scene.penalised}
      />
    </div>
  )
  return (
    <div className="relative size-full overflow-hidden">
      {flat ? (
        plan
      ) : (
        <Fallback to={plan}>
          <Suspense fallback={plan}>
            <p className="sr-only">{label}</p>
            <GroundScene {...scene} camera={view} still={still} />
          </Suspense>
        </Fallback>
      )}
      <div
        role="group"
        aria-label="View"
        className="absolute inset-x-3 bottom-3 flex flex-wrap justify-end gap-1.5"
      >
        {!flat &&
          !camera &&
          views.map((name) => (
            <ViewButton key={name} on={view === name} onClick={() => setChosen(name)}>
              {CAMERAS[name].label}
            </ViewButton>
          ))}
        {hasWebGL() && (
          <ViewButton on={flat} onClick={() => setFlat(!flat)}>
            2D plan
          </ViewButton>
        )}
      </div>
    </div>
  )
}

export function ViewButton({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="min-h-9 rounded-sm border border-line bg-night px-2.5 text-sm font-medium hover:border-floodlight aria-pressed:border-floodlight aria-pressed:bg-floodlight aria-pressed:text-night"
    >
      {children}
    </button>
  )
}
