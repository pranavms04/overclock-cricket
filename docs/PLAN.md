# OverClock working plan

One page to see where the project stands, what comes next and what "done" means for each phase.
Work stops after every phase for approval.

| Phase | What it delivers            | Status      |
| ----- | --------------------------- | ----------- |
| 1     | Foundation                  | Done        |
| 2     | 3D core, with real photos   | Done        |
| 3     | Captain's decision          | Done        |
| 4     | Story page                  | Done        |
| 5     | Tagger, API and database    | Done        |
| 6     | Real data and models        | Done        |
| 7     | Replay, insights and method | Done        |
| 8     | Polish and deploy           | In progress |

## Phase 3: captain's decision (`/decide`)

- A simulator that plays out the rest of the innings thousands of times for each legal bowler.
- One card per bowler: time, runs, penalty risk and win probability, always as ranges.
- Pick a bowler, watch the over in 3D, see the ring and score move on.
- Dew, extra time, undo, restart and speed controls.
- "Your captaincy vs the model", over by over, with a link that replays the same innings.

**Done when:** a full innings can be played on desktop and mobile without breaking a bowling rule,
with the API off, and with 3D off.

**Still sample data.** The simulator is real code, but every rate it uses is invented until Phase 6.

## Phase 4: story (`/`)

- Seven scroll-driven scenes, from the burning rope to "Take the captaincy".
- Scrolling works both ways and never hijacks scroll speed. Skip button and progress always shown.
- Reuses the Phase 2 ground and the Phase 3 simulator.

**Done when:** a first-time visitor can explain the problem after 30 seconds, and reduced-motion and
no-3D visitors get still versions of all seven scenes.

## Phase 5: tagger, API and database

- Keyboard tool for recording when each over starts and ends, with undo, autosave and CSV export.
- FastAPI endpoints, PostgreSQL tables and migrations, login for the tagger, Docker.

**Done when:** an innings can be tagged, saved, edited and exported, and the public site still works
with the API switched off.

**Decided:** one password-protected account, and a PostgreSQL database on this computer.

**Also done early, at your request:** all 1,243 IPL matches from Cricsheet (2008 to 2026) are loaded
over by over, so the tagger starts from a real match. They contain no times and no pace or spin
labels; both come from tagging.

## Phase 6: real data and models

- Cricsheet and Open-Meteo pipeline, joined to your tagged timings.
- Seconds-per-over, runs-and-wickets and win-probability models, tested on unseen matches.
- Real results replace the sample scenario; the "Sample data" badge goes only where that is true.

**Done when:** each model is compared with a simple average, split by match and by season, and the
results are published even if they are poor.

**Result:** the runs, wickets and win models and the simulator are tested on unseen matches, and
every score is on the Method page. The dew check found no clear sign that dew costs spin more than
pace. `/decide` opens on a real match.

**Still open:** over times. The model is written and tested on made-up times, but reports nothing
until 20 innings have been timed in the tagger. Until then over times, and the cost of the penalty,
stay labelled as sample data.

## Phase 7: replay, insights and method

- `/match/:id`: the 3D field, a slider and aligned charts. Choosing an over moves all of them, and
  the address remembers it. Six real matches from 2026, plus two invented ones.
- `/insights`: four charts from real matches and four seconds-per-over charts, each with its sample
  size and a table.
- `/method`: how the replays work, and test results for the new first-innings win model.

**Done when:** selecting an over moves the field and all three charts together.

**Waiting for timed innings.** Real matches show no clock or penalty risk, and the four
seconds-per-over charts use invented numbers. Both switch to real data by themselves: a replay once
its innings is timed, the charts and the risk forecast once 20 innings are.

**Left for Phase 8:** the Method page's link to the code, because there is no public repository yet.

## Phase 8: polish and deploy

- Speed on a real mid-range phone, accessibility review, README screenshots.
- Static hosting plus a containerised API.

**Done when:** every item in the brief's definition of done has been checked on the live site.

**Needed from you:** a hosting account, a GitHub repository and a domain if you want one.

## To check against the official playing conditions

- Whether the cut-off is tested at the start or the end of the 20th over.
- Powerplay limit of two fielders outside the circle (added to the brief's rules).
- How bowler quotas, the powerplay and time-outs shrink in a shortened innings (not handled yet).
