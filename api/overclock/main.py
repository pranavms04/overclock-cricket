"""FastAPI app. The public site never needs it: only the tagger and custom simulations do."""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from overclock import auth
from overclock.db import DelayRow, InningsRow, MatchRow, OverRow, session
from overclock.limits import BodyLimit, RateLimit
from overclock.rules import load_rules
from overclock.schemas import (
    MatchCard,
    MatchChoice,
    MatchSummary,
    MatchTimings,
    SavedInnings,
    SimulateRequest,
    Strict,
    TaggedInnings,
    TaggedMatch,
)
from overclock.settings import Settings, get_settings
from overclock.simulate import TRIALS, Option, forecast

Db = Annotated[Session, Depends(session)]
Config = Annotated[Settings, Depends(get_settings)]

app = FastAPI(title="OverClock API", version="0.2.0")
app.add_middleware(BodyLimit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(OperationalError)
def database_down(_: Request, error: OperationalError) -> JSONResponse:
    logging.getLogger("overclock").error("database error: %s", error.orig)
    return JSONResponse({"detail": "The database is not answering"}, 503)


@app.exception_handler(RequestValidationError)
def invalid(_: Request, error: RequestValidationError) -> JSONResponse:
    """Says what is wrong without repeating what was sent, which might be a password."""
    problems = [{"where": list(e["loc"]), "problem": e["msg"]} for e in error.errors()]
    return JSONResponse({"detail": problems}, 422)


class Health(BaseModel):
    status: Literal["ok"]
    rules_schema_version: int


@app.get("/health")
def health() -> Health:
    return Health(status="ok", rules_schema_version=load_rules().schema_version)


# Sign-in


class Login(Strict):
    password: Annotated[str, Field(min_length=1, max_length=200)]


@app.post("/session", status_code=204, dependencies=[Depends(RateLimit(each=5, total=20))])
def sign_in(login: Login, response: Response, settings: Config) -> None:
    if not settings.password_hash or not settings.secret_key:
        raise HTTPException(503, "Sign-in is not set up on this server")
    if not auth.check_password(login.password, settings.password_hash.get_secret_value()):
        raise HTTPException(401, "Wrong password")
    response.set_cookie(
        auth.COOKIE,
        auth.new_session(settings),
        max_age=auth.SESSION_SECONDS,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )


@app.get("/session", status_code=204, dependencies=[Depends(auth.signed_in)])
def check_session() -> None:
    """Tells the tagger whether it is still signed in."""


@app.post("/session/end", status_code=204)
def sign_out(response: Response) -> None:
    response.delete_cookie(auth.COOKIE)


# Public: finished innings only

PLAIN_FIELDS = [name for name in TaggedInnings.model_fields if name not in ("match", "overs")]


def _saved(row: InningsRow) -> SavedInnings:
    m = row.match
    return SavedInnings.model_validate(
        {
            "id": row.id,
            "match": {"title": m.title, "venue": m.venue, "played_on": m.played_on},
            **{name: getattr(row, name) for name in PLAIN_FIELDS},
            "overs": [
                {
                    "over": o.number,
                    "bowler": o.bowler,
                    "bowler_type": o.bowler_type,
                    "start_seconds": o.start_seconds,
                    "end_seconds": o.end_seconds,
                    "wickets": o.wickets,
                    "delays": [
                        {"type": d.type, "start_seconds": d.start_seconds, "seconds": d.seconds}
                        for d in o.delays
                    ],
                }
                for o in row.overs
            ],
        }
    )


@app.get("/matches")
def matches(db: Db) -> list[MatchSummary]:
    rows = db.scalars(select(MatchRow).order_by(MatchRow.played_on.desc(), MatchRow.title))
    return [
        MatchSummary.model_validate(
            {
                "id": m.id,
                "title": m.title,
                "venue": m.venue,
                "played_on": m.played_on,
                "is_sample": m.is_sample,
                "innings": finished,
            }
        )
        for m in rows
        if (finished := [i.number for i in m.innings if i.complete])
    ]


@app.get("/matches/{match_id}")
def match(match_id: int, db: Db) -> MatchTimings:
    row = db.get(MatchRow, match_id)
    innings = [_saved(i) for i in row.innings if i.complete] if row else []
    if row is None or not innings:
        raise HTTPException(404, "No such match")
    return MatchTimings(
        id=row.id,
        title=row.title,
        venue=row.venue,
        played_on=row.played_on,
        is_sample=row.is_sample,
        innings=innings,
    )


class Simulation(Strict):
    is_sample: bool  # carried over from the scenario that was sent
    trials: int
    options: list[Option]


@app.post("/simulate", dependencies=[Depends(RateLimit(each=10, total=60))])
def simulate(request: SimulateRequest) -> Simulation:
    return Simulation(
        is_sample=request.scenario.is_sample,
        trials=TRIALS,
        options=forecast(request.scenario, load_rules()),
    )


# Tagger: signed in only

tagger = APIRouter(prefix="/tagger/innings", dependencies=[Depends(auth.signed_in)])


def _match_for(db: Session, wanted: TaggedMatch, current: MatchRow | None) -> MatchRow:
    """Finds or creates the match. Renames the current one if no other innings uses it."""
    row = db.scalar(select(MatchRow).filter_by(title=wanted.title, played_on=wanted.played_on))
    ours = current is not None and current.cricsheet_id is None
    if row is None and current and ours and len(current.innings) == 1:
        row = current
        row.title, row.played_on = wanted.title, wanted.played_on
    if row is None:
        row = MatchRow(title=wanted.title, played_on=wanted.played_on, is_sample=False)
    if row.cricsheet_id is None:
        row.venue = wanted.venue
    db.add(row)
    return row


def _store(db: Session, row: InningsRow, data: TaggedInnings) -> SavedInnings:
    previous = row.match
    try:
        with db.no_autoflush:
            row.match = _match_for(db, data.match, previous)
            for name in PLAIN_FIELDS:
                setattr(row, name, getattr(data, name))
            row.overs = []
            db.add(row)
        # Old overs go first, because the new ones reuse their keys.
        db.flush()
        row.overs = [
            OverRow(
                number=o.over,
                **o.model_dump(exclude={"over", "delays"}),
                delays=[DelayRow(**d.model_dump()) for d in o.delays],
            )
            for o in data.overs
        ]
        db.flush()
    except IntegrityError as error:
        raise HTTPException(
            409, "That innings of this match is already saved. Open the saved one instead."
        ) from error
    if previous and previous is not row.match:
        db.refresh(previous)
        if not previous.innings and previous.cricsheet_id is None:
            db.delete(previous)
    return _saved(row)


@tagger.get("")
def saved_innings(db: Db) -> list[SavedInnings]:
    rows = db.scalars(select(InningsRow).order_by(InningsRow.updated_at.desc()))
    return [_saved(row) for row in rows]


@tagger.post("", status_code=201)
def create_innings(data: TaggedInnings, db: Db) -> SavedInnings:
    return _store(db, InningsRow(), data)


@tagger.put("/{innings_id}")
def replace_innings(innings_id: int, data: TaggedInnings, db: Db) -> SavedInnings:
    row = db.get(InningsRow, innings_id, with_for_update=True)
    if row is None:
        raise HTTPException(404, "No such innings")
    return _store(db, row, data)


picker = APIRouter(prefix="/tagger/matches", dependencies=[Depends(auth.signed_in)])


def _choice(m: MatchRow) -> dict[str, object]:
    return {
        "id": m.id,
        "title": m.title,
        "venue": m.venue,
        "played_on": m.played_on,
        "season": m.season,
    }


@picker.get("")
def find_matches(db: Db, q: Annotated[str, Query(max_length=100)] = "") -> list[MatchChoice]:
    """Real matches containing every word of `q`, newest first."""
    text = func.concat_ws(" ", MatchRow.title, MatchRow.venue, MatchRow.season, MatchRow.played_on)
    query = select(MatchRow).where(MatchRow.cricsheet_id.is_not(None))
    for word in q.split():
        query = query.where(text.icontains(word, autoescape=True))
    rows = db.scalars(query.order_by(MatchRow.played_on.desc(), MatchRow.id).limit(25))
    return [MatchChoice.model_validate(_choice(m)) for m in rows]


@picker.get("/{match_id}")
def match_card(match_id: int, db: Db) -> MatchCard:
    row = db.get(MatchRow, match_id)
    if row is None or row.cricsheet_id is None:
        raise HTTPException(404, "No such match")
    names = {o.bowler for card in row.scorecards for o in card.overs}
    known = db.execute(
        select(OverRow.bowler, OverRow.bowler_type)
        .join(InningsRow, InningsRow.id == OverRow.innings_id)
        .where(OverRow.bowler.in_(names), OverRow.bowler_type.is_not(None))
        .order_by(InningsRow.updated_at)
    )
    return MatchCard.model_validate(
        {
            **_choice(row),
            "bowler_types": {bowler: kind for bowler, kind in known},
            "innings": [
                {
                    "number": card.number,
                    "batting_team": card.batting_team,
                    "bowling_team": card.bowling_team,
                    "target_overs": card.target_overs,
                    "overs": [
                        {
                            "over": o.over_number,
                            "bowler": o.bowler,
                            "balls": o.balls,
                            "runs": o.runs,
                            "wickets": o.wickets,
                            "reviews": o.reviews,
                        }
                        for o in card.overs
                    ],
                }
                for card in row.scorecards
            ],
        }
    )


app.include_router(tagger)
app.include_router(picker)
