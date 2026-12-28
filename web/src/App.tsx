import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import Story from './pages/Story'

// The landing page ships in the first bundle; everything else loads on demand.
const Decide = lazy(() => import('./pages/Decide'))
const Matches = lazy(() => import('./pages/Matches'))
const MatchReplay = lazy(() => import('./pages/MatchReplay'))
const Insights = lazy(() => import('./pages/Insights'))
const Method = lazy(() => import('./pages/Method'))
const CaseStudy = lazy(() => import('./pages/CaseStudy'))
const Lab = lazy(() => import('./pages/Lab'))
const Tagger = lazy(() => import('./pages/Tagger'))
const NotFound = lazy(() => import('./pages/NotFound'))

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Story />} />
        <Route path="decide" element={<Decide />} />
        <Route path="match" element={<Matches />} />
        <Route path="match/:id" element={<MatchReplay />} />
        <Route path="insights" element={<Insights />} />
        <Route path="method" element={<Method />} />
        <Route path="case-study" element={<CaseStudy />} />
        <Route path="lab" element={<Lab />} />
        <Route path="tagger" element={<Tagger />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
