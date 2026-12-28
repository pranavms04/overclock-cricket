import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SCENES, sceneStarts } from './direct'

gsap.registerPlugin(ScrollTrigger)

/** Matches the page's two-column breakpoint. */
const WIDE = '(min-width: 64rem)'
/** Share of the screen left for text when the scene sits above it. Matches the CSS. */
const STACKED = 0.58

/**
 * Reports a playhead (2.5 is halfway through scene 3) as the page scrolls. The page scrolls
 * natively; the playhead trails it by a fraction of a second to smooth out wheel steps.
 */
export function followScroll(sections: HTMLElement, onMove: (playhead: number) => void) {
  const media = gsap.matchMedia()
  media.add({ wide: WIDE, stacked: `not all and ${WIDE}` }, ({ conditions }) => {
    const visible = conditions?.wide ? 1 : STACKED
    const head = { at: 0 }
    const starts = sceneStarts(visible)
    const film = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: sections,
        start: () => `top ${Math.round(window.innerHeight * (1 - visible))}px`,
        end: 'bottom bottom',
        scrub: 0.35,
        invalidateOnRefresh: true,
      },
      onUpdate: () => onMove(head.at),
    })
    for (let i = 0; i < SCENES; i++)
      film.to(head, { at: i + 1, duration: (starts[i + 1] ?? 0) - (starts[i] ?? 0) })
  })
  return () => media.revert()
}
