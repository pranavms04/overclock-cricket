"""Does the site's simulator give sensible win chances for real chases it has not seen?"""

from concurrent.futures import ProcessPoolExecutor

import pandas as pd
from overclock.rules import load_rules
from overclock.schemas import Scenario
from overclock.simulate import forecast

from overclock_ml.evaluate import FIRST_TEST_SEASON
from overclock_ml.scenario import fit, freeze

AFTER = 12


def _chance(text: str) -> float | None:
    """Average over the legal bowlers: the real captain did not always follow the best plan."""
    options = forecast(Scenario.model_validate_json(text), load_rules())
    if not options:
        return None
    return sum(o.win_probability.mid for o in options) / len(options)


def tuned(s: Scenario, shift: float, uncertainty: float) -> Scenario:
    """Adds `shift` runs to every over and widens how unsure each bowler's average is."""
    doubt = s.model.uncertainty.model_copy(update={"runs": uncertainty})
    model = s.model.model_copy(update={"uncertainty": doubt})
    bowlers = [
        b.model_copy(update={"runs": b.runs.model_copy(update={"mean": b.runs.mean + shift})})
        for b in s.bowlers
    ]
    return s.model_copy(update={"model": model, "bowlers": bowlers})


def situations(
    o: pd.DataFrame, chases: pd.DataFrame, seasons: list[int]
) -> list[tuple[str, int, Scenario]]:
    """Every chase after 12 overs, with rates learned from earlier seasons only. The clock is
    switched off, because no real over times exist."""
    out = []
    states = chases[chases["over"] == AFTER + 1]
    for season in seasons:
        models = fit(o[(o["season"] < season) & o["usable"]])
        for r in states[states["season"] == season].itertuples():
            s = freeze(o, r.match_id, AFTER, models)
            if s:
                untimed = s.state.model_copy(update={"allowance_seconds": 7200})
                out.append((r.match_id, int(r.defended), s.model_copy(update={"state": untimed})))
    return out


def chances(
    found: list[tuple[str, int, Scenario]], settings: list[tuple[float, float]]
) -> list[pd.DataFrame]:
    texts = [tuned(s, *k).model_dump_json() for k in settings for _, _, s in found]
    with ProcessPoolExecutor(6) as pool:
        p = list(pool.map(_chance, texts, chunksize=8))
    base = pd.DataFrame(found, columns=["match_id", "defended", "scenario"])[
        ["match_id", "defended"]
    ]
    n = len(found)
    return [base.assign(p=p[i * n : (i + 1) * n]).dropna() for i in range(len(settings))]


TUNING_SEASONS = [2014, 2015, 2016, 2017]
SETTINGS = [(shift, doubt) for shift in (0.0, 0.5, 1.0) for doubt in (0.3, 1.5, 2.5)]


def tune(o: pd.DataFrame, chases: pd.DataFrame) -> tuple[tuple[float, float], list[float]]:
    """Picks the settings on seasons before the first test season."""
    assert max(TUNING_SEASONS) < FIRST_TEST_SEASON
    tables = chances(situations(o, chases, TUNING_SEASONS), SETTINGS)
    errors = [float(((t["p"] - t["defended"]) ** 2).mean()) for t in tables]
    return SETTINGS[errors.index(min(errors))], errors


def run(o: pd.DataFrame, chases: pd.DataFrame, settings: tuple[float, float]) -> pd.DataFrame:
    seasons = sorted(int(s) for s in o["season"].unique() if s >= FIRST_TEST_SEASON)
    return chances(situations(o, chases, seasons), [settings])[0].reset_index(drop=True)
