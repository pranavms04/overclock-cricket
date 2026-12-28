import { Link } from 'react-router'
import { Page } from '../components/Page'
import { REPO_URL } from '../data/repo'
import { formatClock } from '../domain/clock'
import { TRIALS } from '../domain/forecast'
import { rules } from '../domain/rules'
import { Findings } from './method/Findings'

export default function Method() {
  return (
    <Page title="Method">
      <div className="max-w-prose space-y-8 text-lg [&_h2]:mb-2 [&_h2]:text-3xl">
        <p>
          In a hurry? The{' '}
          <Link className="underline" to="/case-study">
            case study
          </Link>{' '}
          covers the project in about two minutes.
        </p>
        <section>
          <h2>What is real and what is not</h2>
          <p>
            Runs, wickets and win chances are learned from real IPL matches. Over times are not:
            nobody publishes them, so they stay invented until enough have been recorded by hand.
            The cost of losing a boundary fielder is invented too. Anything that uses an invented
            number carries a “Sample data” badge.
          </p>
        </section>
        <Findings />
        <section>
          <h2>Rules used</h2>
          <p>
            An innings is allowed{' '}
            {formatClock(rules.innings.play_seconds + rules.innings.timeout_seconds)}, including
            time-outs. A shortened innings loses {formatClock(rules.innings.seconds_per_over_lost)}{' '}
            for each over lost. The cut-off is currently tested at the{' '}
            {rules.cutoff.test === 'start_of_20th' ? 'start' : 'end'} of the 20th over; published
            sources differ, so this is a setting.
          </p>
          <p className="mt-3">{rules.notice}.</p>
        </section>
        <section>
          <h2>How the captain’s decision works</h2>
          <p>
            For each bowler who may bowl next, the site finds the most promising legal way to use
            the remaining overs, then plays it out {TRIALS.toLocaleString('en')} times. If the final
            over starts late, it costs extra runs. Options are ranked by how often the bowling side
            wins; a tie counts as half.
          </p>
          <p className="mt-3">
            It simplifies: plans are not changed mid-innings, every batter is the same, and late
            overs differ only by bowler. For the real situations, two settings were tuned on the
            2014 to 2017 seasons so that its win chances matched what happened. One of them adds a
            run to every over, so the runs shown for a single over are slightly high.
          </p>
        </section>
        <section>
          <h2>How the replays work</h2>
          <p>
            Scores and balls are real. The win chance after each over comes from two models, one for
            each innings, trained only on seasons before the match. They know the score, the overs
            and the wickets. They do not know who is batting, who is left to bowl, or the ground
            beyond its usual scoring.
          </p>
          <p className="mt-3">
            Time against schedule and penalty risk appear only for innings somebody has timed. For
            other real matches the page says so and leaves them out.
          </p>
        </section>
        <section>
          <h2>Sources and known limits</h2>
          <p>
            Ball-by-ball results come from Cricsheet and hourly weather from Open-Meteo. Dew is
            estimated from temperature and humidity over an area several kilometres wide, not
            measured on the grass.
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>
              Cricsheet does not say who bowls pace or spin. An AI assistant labelled 382 bowlers
              from general knowledge, and the labels have not been checked against a source.
            </li>
            <li>
              Start times are assumed from the usual IPL schedule, so weather hours may be off for
              matches that were moved or delayed.
            </li>
            <li>Captains choose spin when they expect it to work, which can hide a cost of dew.</li>
          </ul>
        </section>
        {REPO_URL && (
          <section>
            <h2>The code</h2>
            <p>
              Everything here can be read and rerun from{' '}
              <a className="underline" href={REPO_URL}>
                the project’s code
              </a>
              .
            </p>
          </section>
        )}
        <section id="photos">
          <h2>Photos and 3D</h2>
          <p>
            The stands behind the 3D ground are a real photograph:{' '}
            <a
              className="underline"
              href="https://commons.wikimedia.org/wiki/File:Eden_Park_at_Dusk,_2013.jpg"
            >
              Eden Park at Dusk, 2013
            </a>{' '}
            by{' '}
            <a className="underline" href="https://www.flickr.com/photos/kiwi/8457198163">
              Kiwi Flickr
            </a>
            , used under{' '}
            <a className="underline" href="https://creativecommons.org/licenses/by/2.0/">
              CC BY 2.0
            </a>
            . It has been cropped and mirrored, and sponsor boards are blurred. Page banners are
            public-domain photos by Pattav2 (Melbourne) and PaddyBriggs (Trent Bridge). Grass and
            pitch textures are CC0, from Poly Haven.
          </p>
          <p className="mt-3">
            The players are 3D figures made for this site and do not depict anyone. Their timings
            are choreography, not measurements.
          </p>
        </section>
      </div>
    </Page>
  )
}
