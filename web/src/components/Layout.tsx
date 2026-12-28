import { Suspense, useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Logo } from './Logo'

const NAV = [
  ['/', 'Story'],
  ['/decide', 'Decide'],
  ['/match', 'Replay'],
  ['/insights', 'Insights'],
  ['/method', 'Method'],
] as const

export function Layout() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)

  // On navigation, move focus to the new page so keyboard and screen-reader users follow it.
  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [pathname])

  return (
    <div className="flex min-h-dvh flex-col font-sans">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-10 focus:bg-floodlight focus:px-4 focus:py-2 focus:text-night"
      >
        Skip to content
      </a>
      <header className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 px-5 py-3 sm:px-8 lg:px-12">
        <Link to="/" aria-label="OverClock home" className="py-2">
          <Logo />
        </Link>
        <nav aria-label="Main" className="-mx-2">
          <ul className="flex flex-wrap">
            {NAV.map(([to, label]) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === '/'}
                  className="flex min-h-11 items-center px-2 text-muted underline-offset-8 hover:text-floodlight aria-[current=page]:text-floodlight aria-[current=page]:underline sm:px-3"
                >
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main id="main" ref={main} tabIndex={-1} className="flex flex-1 flex-col">
        <Suspense fallback={<p className="min-h-dvh px-5 py-10 sm:px-8 lg:px-12">Loading page…</p>}>
          <Outlet />
        </Suspense>
      </main>

      <footer className="border-t border-line px-5 py-6 text-sm text-muted sm:px-8 lg:px-12">
        <p className="text-floodlight">
          Independent project. Not affiliated with the BCCI, the IPL or any franchise.
        </p>
        <p className="mt-2 max-w-3xl">
          Match data source:{' '}
          <a className="underline" href="https://cricsheet.org/">
            Cricsheet
          </a>{' '}
          (Open Data Commons Attribution License). Weather data source:{' '}
          <a className="underline" href="https://open-meteo.com/">
            Open-Meteo
          </a>
          .{' '}
          <Link className="underline" to="/case-study">
            Case study
          </Link>
          .{' '}
          <Link className="underline" to="/method">
            Photo credits
          </Link>
          .{' '}
          <Link className="underline" to="/lab">
            Animation lab
          </Link>
          .{' '}
          <Link className="underline" to="/tagger">
            Tagger
          </Link>
        </p>
      </footer>
    </div>
  )
}
