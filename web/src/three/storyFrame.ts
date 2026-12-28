/** Values the story changes on every frame. They go through a ref, so React stays out of it. */
export interface StoryFrame {
  /** Delivery time for the players in the middle; null means they are waiting. */
  time: number | null
  /** Delivery times for the two bowlers in the split view. */
  pace: number
  spin: number
  /** 0 to 1: the field change. */
  shift: number
  /** 0 to 1: the boundary fielder's jog inside the circle. */
  inside: number
  /** 0 to 1: a fielder asking for a review. */
  signal: number
  /** 0 to 1: simulated ball paths drawn, then faded down to one. */
  grow: number
  settle: number
}
