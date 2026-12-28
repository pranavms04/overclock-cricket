import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Page } from '../components/Page'
import { QueryState } from '../components/QueryState'
import { useResults } from '../data/queries'
import { REPO_URL } from '../data/repo'
import type { Results } from '../data/schemas'
import { percent } from './decide/format'
import { dewAnswer } from './method/dew'

const FINAL = '/decide?m=mumbai-indians-2019-05-12'
const AUTHOR = 'pranavms04'
const count = (n: number) => n.toLocaleString('en')

/** The whole project in about two minutes, for someone deciding whether to look further. */
export default function CaseStudy() {
  const { data, error, refetch } = useResults()
  return (
    <Page title="Case study">
      <p className="max-w-prose text-2xl">
        A T20 side that bowls too slowly loses a boundary fielder for the last over. So who should
        bowl next: the best bowler or the quickest?
      </p>
      <p className="mt-4 max-w-prose text-lg">
        OverClock turns that question into something you can play. You captain the last eight overs
        of a real IPL chase, then see what a model would have done and what really happened.
      </p>
      <p className="mt-4">
        Made by{' '}
        <a className="font-semibold underline" href={`https://github.com/${AUTHOR}`}>
          {AUTHOR} on GitHub
        </a>
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Link
          to={FINAL}
          className="flex min-h-11 items-center rounded-sm bg-floodlight px-4 font-semibold text-night"
        >
          Captain the 2019 final
        </Link>
        {REPO_URL && (
          <a className="flex min-h-11 items-center underline" href={REPO_URL}>
            Read the code
          </a>
        )}
        <Link className="flex min-h-11 items-center underline" to="/method">
          Read the full method
        </Link>
      </div>
      <img
        src={`${import.meta.env.BASE_URL}photos/case-study.webp`}
        alt="The captain’s decision page for the 2019 final: a 3D ground with the time left drawn on the rope, beside cards that compare the bowlers. A badge says that times and penalty cost are sample data."
        width={1280}
        height={800}
        className="mt-8 h-auto w-full border border-line"
      />

      <div className="mt-10 max-w-prose space-y-8 text-lg [&_h2]:mb-2 [&_h2]:text-3xl">
        {data ? (
          <Evidence results={data} />
        ) : (
          <QueryState what="the results" error={error} onRetry={() => void refetch()} />
        )}
        <Section title="What is still missing">
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Nobody publishes how long overs take, so over times and the cost of a penalty are
              invented. The site labels them “Sample data”.
            </li>
            <li>The simulator treats every batter the same.</li>
            <li>
              An AI assistant labelled the bowlers as pace or spin, and nobody has checked the
              labels yet.
            </li>
          </ul>
          <p className="mt-3">
            So it is a way to think about the decision, not a tool for a real dugout. The next step
            is timing real innings with the site’s own <TextLink to="/tagger">tagger</TextLink>.
          </p>
        </Section>
        <Section title="How it is built">
          <dl className="grid gap-x-6 sm:grid-cols-[8rem_1fr] [&_dd]:mb-2 [&_dt]:text-muted">
            <dt>Website</dt>
            <dd>React, TypeScript, Three.js, Tailwind CSS</dd>
            <dt>Models</dt>
            <dd>Python, pandas, scikit-learn, LightGBM, MLflow</dd>
            <dt>API</dt>
            <dd>FastAPI, PostgreSQL, Docker. Used only by the tagger.</dd>
            <dt>Release</dt>
            <dd>
              GitHub Actions tests the website, models and API, and publishes only if all of them
              pass.
            </dd>
            <dt>AI</dt>
            <dd>Built with Claude Code as a coding partner.</dd>
          </dl>
        </Section>
      </div>
    </Page>
  )
}

/** Every number here is read from results.json, which the ml pipeline writes. */
function Evidence({ results }: { results: Results }) {
  const { simulator, dew } = results
  const cut = (model: string) =>
    results.scores.find((s) => s.question === 'chase' && s.split === 'season' && s.model === model)
      ?.gain?.mid
  return (
    <>
      <Section title="Does it work?">
        <p>
          The data covers {count(results.matches)} IPL matches. For each season from{' '}
          {results.first_test_season}, the simulator learned only from earlier seasons, then played
          out that season’s chases. Over {count(simulator.matches)} of them, its squared error was{' '}
          <strong>{percent(1 - simulator.error / simulator.baseline_error)} lower</strong> than
          always guessing the average. That test covers runs and wickets, not the clock.
        </p>
      </Section>
      <Section title="What the data changed">
        <p>
          The project began with a common belief: dew makes the ball slippery and hurts spin
          bowlers. Does it? {dewAnswer(dew)} That comes from {count(dew.matches)} night matches,
          with dew estimated from weather records. So the simulator gives dew no cost in real
          matches, and the site says why.
        </p>
      </Section>
      <Section title="Two decisions worth asking about">
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Test on later seasons, not random overs.</strong> Overs from one match resemble
            each other, so mixing them could make the models look better than they are.
          </li>
          <li>
            <strong>Keep the simpler model.</strong> For chases, logistic regression cut the error
            by {cut('logistic')}% and LightGBM by {cut('lightgbm')}%. The simpler one did just as
            well, and it is easier to explain.
          </li>
        </ul>
      </Section>
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="underline" to={to}>
      {children}
    </Link>
  )
}
