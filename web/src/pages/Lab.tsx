import { useState, type ReactNode } from 'react'
import { SceneLayout } from '../components/Page'
import { Scene, ViewButton } from '../components/Scene'
import { clockStatus } from '../domain/clock'
import { CAMERAS, type CameraName } from '../three/cameras'
import { timeline } from '../three/delivery'
import type { Bowling, Shot } from '../three/pose'

/** Each part of the ball, so an animation can be watched alone. */
const parts = (kind: Bowling) => {
  const t = timeline(kind)
  return [
    ['Run-up', 0],
    ['Release', t.release],
    ['Shot', t.contact],
    ['Walk back', t.dead],
  ] as const
}

export default function Lab() {
  const [kind, setKind] = useState<Bowling>('pace')
  const [shot, setShot] = useState<Shot>('defend')
  const [camera, setCamera] = useState<CameraName>('bowler')
  const [playing, setPlaying] = useState(true)
  const [slow, setSlow] = useState(false)
  const [time, setTime] = useState(0)
  const [dew, setDew] = useState(0)
  const [left, setLeft] = useState(60)
  const [penalised, setPenalised] = useState(false)
  const { end } = timeline(kind)

  return (
    <SceneLayout
      scene={
        <Scene
          camera={camera}
          kind={kind}
          shot={shot}
          dew={dew}
          speed={slow ? 0.25 : 1}
          at={playing ? undefined : time}
          onTime={setTime}
          remaining={left / 100}
          status={clockStatus(left * 8, penalised)}
          penalised={penalised}
          label={`3D ground. A ${kind} bowler, ${time.toFixed(1)} seconds into the delivery.`}
        />
      }
    >
      <title>Animation lab | OverClock</title>
      <h1 className="text-4xl sm:text-5xl">Animation lab</h1>
      <div className="mt-5 space-y-5">
        <Choice label="Bowler">
          {(['pace', 'spin'] as const).map((k) => (
            <ViewButton
              key={k}
              on={kind === k}
              onClick={() => {
                setKind(k)
                setTime(0)
              }}
            >
              {k === 'pace' ? 'Pace' : 'Spin'}
            </ViewButton>
          ))}
        </Choice>
        <Choice label="Shot">
          {(['defend', 'drive'] as const).map((s) => (
            <ViewButton key={s} on={shot === s} onClick={() => setShot(s)}>
              {s === 'defend' ? 'Defensive' : 'Big hit'}
            </ViewButton>
          ))}
        </Choice>
        <Choice label="Camera">
          {(Object.keys(CAMERAS) as CameraName[]).map((c) => (
            <ViewButton key={c} on={camera === c} onClick={() => setCamera(c)}>
              {CAMERAS[c].label}
            </ViewButton>
          ))}
        </Choice>
        <Choice label="Jump to">
          {parts(kind).map(([name, t]) => (
            <ViewButton
              key={name}
              on={false}
              onClick={() => {
                setPlaying(false)
                setTime(t)
              }}
            >
              {name}
            </ViewButton>
          ))}
        </Choice>
        <Slider
          label="Time in the ball"
          value={time}
          max={end - 0.01}
          step={0.01}
          text={`${time.toFixed(2)} s`}
          onChange={(t) => {
            setPlaying(false)
            setTime(t)
          }}
        />
        <Choice label="Playback">
          <ViewButton on={playing} onClick={() => setPlaying(!playing)}>
            {playing ? 'Playing' : 'Play'}
          </ViewButton>
          <ViewButton on={slow} onClick={() => setSlow(!slow)}>
            Slow motion
          </ViewButton>
          <ViewButton on={penalised} onClick={() => setPenalised(!penalised)}>
            Penalty
          </ViewButton>
        </Choice>
        <Slider
          label="Dew"
          value={dew}
          max={1}
          step={0.05}
          text={`${Math.round(dew * 100)}%`}
          onChange={setDew}
        />
        <Slider
          label="Clock left"
          value={left}
          max={100}
          step={1}
          text={`${left}%`}
          onChange={setLeft}
        />
      </div>
    </SceneLayout>
  )
}

function Choice({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 text-sm text-muted">{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function Slider(p: {
  label: string
  value: number
  max: number
  step: number
  text: string
  onChange: (v: number) => void
}) {
  return (
    <label className="block">
      <span className="flex justify-between">
        <span className="text-sm text-muted">{p.label}</span>
        <span className="clock text-xl">{p.text}</span>
      </span>
      <input
        type="range"
        min={0}
        max={p.max}
        step={p.step}
        value={p.value}
        aria-valuetext={p.text}
        onChange={(e) => p.onChange(Number(e.target.value))}
        className="h-8 w-full cursor-pointer accent-floodlight"
      />
    </label>
  )
}
