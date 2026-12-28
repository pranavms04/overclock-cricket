/** Shared look for every chart. Text uses text colours; marks carry the meaning. */
export const AXIS = {
  stroke: 'var(--color-line)',
  tick: { fill: 'var(--color-muted)', fontSize: 13 },
  tickLine: false,
} as const
export const GRID = { stroke: 'var(--color-line)', strokeOpacity: 0.5 } as const
export const LINE = 'var(--color-floodlight)'
export const QUIET = 'var(--color-muted)'

/** Pace and spin differ by colour, lightness and marker shape. Neither is a status colour. */
export const KIND = {
  pace: { label: 'Pace', color: 'var(--color-floodlight)', shape: 'circle' },
  spin: { label: 'Spin', color: 'var(--color-spin)', shape: 'square' },
} as const
