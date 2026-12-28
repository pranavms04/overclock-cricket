# OverClock

T20 teams that bowl their overs too slowly lose a boundary fielder for the last over.
OverClock shows that trade-off and lets you captain the last eight overs against a simulator.

Independent project. Not affiliated with the BCCI, the IPL or any franchise.

**Live site: [pranavms04.github.io/overclock-cricket](https://pranavms04.github.io/overclock-cricket/)**

Short on time? Read the [two-minute case study](https://pranavms04.github.io/overclock-cricket/case-study/).

![The penalty scene: the rope has turned red and one stretch of boundary has no fielder](docs/screenshots/story.jpg)

## What it does

| Page                                                                        | What you can do there                                                                   |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`/`](https://pranavms04.github.io/overclock-cricket/)                      | Scroll through a 3D story of why time matters and why the choice is hard                |
| [`/decide`](https://pranavms04.github.io/overclock-cricket/decide/)         | Captain the last eight overs of seven real chases, then compare yourself with the model |
| [`/match`](https://pranavms04.github.io/overclock-cricket/match/)           | Replay real 2026 matches over by over, with the field and charts linked                 |
| [`/insights`](https://pranavms04.github.io/overclock-cricket/insights/)     | See what 46,000 overs say about pace, spin, dew and scoring                             |
| [`/method`](https://pranavms04.github.io/overclock-cricket/method/)         | Read how the numbers were made and tested, and what is wrong with them                  |
| [`/case-study`](https://pranavms04.github.io/overclock-cricket/case-study/) | Read the whole project in about two minutes                                             |
| [`/tagger`](https://pranavms04.github.io/overclock-cricket/tagger/)         | Time the overs of a match by keyboard (signs in to the API to save)                     |

| Decide                                                              | Replay                                                              | Insights                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| ![Bowler cards beside a tactical view](docs/screenshots/decide.jpg) | ![A replayed final over under penalty](docs/screenshots/replay.jpg) | ![Runs per over for pace and spin](docs/screenshots/insights.jpg) |

## What the data says, and does not say

- **Real:** runs, wickets and win chances, learned from 1,243 IPL matches (2008 to 2026) and tested
  only on seasons the models had not seen.
- **Invented:** over times and the cost of a penalty. Nobody publishes over times, so they wait for
  innings timed by hand. Anything that uses them is labelled "Sample data" on the site.
- **Dew:** the project began with the idea that dew hurts spin. The data shows no clear sign of it,
  and the site says so.

The [working plan](docs/PLAN.md) lists each phase and what is still open.

## Run it

Needs Node 24.15 or later, and [uv](https://docs.astral.sh/uv/) for the Python side.

```bash
npm --prefix web ci && npm --prefix web run dev
```

The site opens at http://localhost:5173 and does not need the API. Every animation can be
played alone at http://localhost:5173/lab.

## Check it

| Command (from `web/`) | What it covers                                       |
| --------------------- | ---------------------------------------------------- |
| `npm test`            | Cut-off maths, eligibility, penalty, simulator, data |
| `npm run test:e2e`    | Every page on desktop and mobile, with accessibility |
| `npm run lint`        | ESLint                                               |
| `npm run data:sample` | Rewrites the sample data (same bytes every time)     |

From `api/`: `uv run pytest`. The database tests, and `npm run test:e2e-api` in `web/`, also need
`OVERCLOCK_TEST_DATABASE_URL` set to an empty PostgreSQL database whose name ends in `_test`.
They wipe it. If you change the simulator, run `npm run data:forecast-cases` in `web/` so the
Python copy is tested against the new answers.

## Publish it

The site is static files. `npm run build` in `web/` writes them to `web/dist`, one HTML file per
address, so any static host works without redirect rules. Add `-- --base=/folder/` if the site will
not live at the root of its domain, and set `SITE_URL` to its full address for link previews.

On GitHub, set **Settings, Pages, Source** to **GitHub Actions**. Every push to `main` then runs all
the checks and publishes the site if they pass.

The API is a separate container (`docker build -f api/Dockerfile .`) that needs PostgreSQL and the
settings in `api/.env.example`. Set `VITE_API_URL` when building the site to connect the two.
Without it the tagger keeps work in the browser and exports CSV, and nothing else changes.

## Tagger, API and database

The public site never needs these. You need them to save over timings. Docker must be running
(`colima start` if you use Colima).

1. Choose a tagger password. This also creates the other secrets in `api/.env`, which git ignores.

   ```bash
   uv run --directory api overclock-setup
   ```

2. Start the database and the API.

   ```bash
   docker-compose up -d --build --wait
   ```

3. Load the real IPL matches. Download
   [ipl_json.zip](https://cricsheet.org/downloads/ipl_json.zip) into `data/raw/cricsheet/` first.
   Run this again with a newer file at any time; saved timings are kept.

   ```bash
   uv run --directory api overclock-import-ipl
   ```

4. Start the site and open http://localhost:5173/tagger.

`docker-compose down` stops both and keeps the data. The database lives in a Docker volume on your
computer and has no other backup, so download a CSV of anything you would hate to lose.

| Endpoint                                      | Who can use it                       |
| --------------------------------------------- | ------------------------------------ |
| `GET /matches`, `GET /matches/{id}`           | Anyone; finished innings only        |
| `POST /simulate`                              | Anyone; 10 a minute, up to 7 bowlers |
| `POST /tagger/innings`, `PUT .../{id}`, `GET` | Signed in                            |
| `GET /tagger/matches`                         | Signed in; the Cricsheet scorecards  |

Sign-in uses a same-site cookie, so when hosted, the site and the API must share a domain, such as
`example.com` and `api.example.com`. Rate limits are counted per server process.

## Data and models

Needs `data/raw/cricsheet/ipl_json.zip` (see step 3 above). On a Mac, LightGBM also needs
`brew install libomp`.

```bash
uv run --directory ml overclock-build
```

```bash
uv run --directory ml overclock-train
```

```bash
npm --prefix web run data:sample
```

The first command builds tables from Cricsheet and downloads weather (kept in `data/raw`, so only
once). The second tests every model on unseen seasons and writes `results.json` and the real
situations to `web/public/data`. It also reads finished innings from the tagger's database, if that
is running. It writes the match replays and Insights figures too; after timing more innings,
`uv run --directory ml overclock-publish` refreshes just those. The third lists everything new on
the site. Each run is recorded with MLflow in `data/mlruns`.

`ml/reference/bowler_types.csv` says who bowls pace or spin. An AI assistant wrote it from general
knowledge, so check it before relying on it.

## Layout

| Path                        | Purpose                                                     |
| --------------------------- | ----------------------------------------------------------- |
| `config/rules.json`         | League rules, read by both TypeScript and Python            |
| `web/src/domain/`           | Pure cricket logic: clock, eligibility, innings, forecast   |
| `web/src/data/schemas.ts`   | Data types; `api/overclock/schemas.py` mirrors them         |
| `web/src/story/`            | The scroll story: scene script, scroll link, 2D drawings    |
| `web/src/three/`            | 3D ground, players and motion (motion is pure, tested code) |
| `web/public/data/`          | Precomputed JSON the static site reads                      |
| `web/public/photos/`        | Real stadium photos and textures; see `CREDITS.md` there    |
| `web/src/tagger/`           | The over-timing tool: key log, replay clock, saving         |
| `api/`                      | FastAPI service, database tables, Cricsheet import          |
| `api/overclock/simulate.py` | Python copy of the website's simulator, tested to match it  |
| `ml/`                       | Data pipeline, models, tests on unseen seasons, export      |
| `compose.yaml`              | Local PostgreSQL and API                                    |

## Rules to verify

Check `config/rules.json` against the official playing conditions. In particular:

- **Cut-off test.** `start_of_20th` or `end_of_20th`. For `end_of_20th` the penalty must be
  decided before the last over begins, so the code requires that over to start at least
  4:15 before the limit. That is this project's interpretation.
- **Shortened innings.** Bowler quotas, powerplay length and time-outs are not reduced yet.

## Data sources

[Cricsheet](https://cricsheet.org/) (Open Data Commons Attribution License) and
[Open-Meteo](https://open-meteo.com/). Cricsheet scorecards fill in match details in the tagger; Open-Meteo gives the dew estimate. Photo credits are in
[`web/public/photos/CREDITS.md`](web/public/photos/CREDITS.md).
