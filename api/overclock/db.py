"""Database tables. Times are whole seconds since the first ball of the innings."""

from collections.abc import Iterator
from datetime import date, datetime
from functools import lru_cache
from typing import Any

from fastapi import HTTPException
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Engine,
    ForeignKey,
    ForeignKeyConstraint,
    MetaData,
    UniqueConstraint,
    create_engine,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship

from overclock.settings import get_settings


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_N_label)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_N_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class MatchRow(Base):
    __tablename__ = "matches"
    __table_args__ = (UniqueConstraint("played_on", "title"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    venue: Mapped[str]
    played_on: Mapped[date]
    season: Mapped[str | None]
    cricsheet_id: Mapped[str | None] = mapped_column(unique=True)
    is_sample: Mapped[bool]

    innings: Mapped[list["InningsRow"]] = relationship(
        back_populates="match", order_by="InningsRow.number"
    )
    scorecards: Mapped[list["ScorecardRow"]] = relationship(order_by="ScorecardRow.number")


class ScorecardRow(Base):
    """One innings as Cricsheet records it. It has no times, so it stays apart from tagging."""

    __tablename__ = "scorecards"

    match_id: Mapped[int] = mapped_column(ForeignKey("matches.id"), primary_key=True)
    number: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    batting_team: Mapped[str]
    bowling_team: Mapped[str]
    target_overs: Mapped[int | None]  # set for a chase; fewer than 20 after rain

    overs: Mapped[list["ScorecardOverRow"]] = relationship(order_by="ScorecardOverRow.over_number")


class ScorecardOverRow(Base):
    __tablename__ = "scorecard_overs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["match_id", "innings_number"],
            ["scorecards.match_id", "scorecards.number"],
            ondelete="CASCADE",
        ),
    )

    match_id: Mapped[int] = mapped_column(primary_key=True)
    innings_number: Mapped[int] = mapped_column(primary_key=True)
    over_number: Mapped[int] = mapped_column(primary_key=True)
    bowler: Mapped[str]  # whoever started the over
    balls: Mapped[int]  # including wides and no-balls
    runs: Mapped[int]
    wickets: Mapped[int]
    reviews: Mapped[int]


class InningsRow(Base):
    __tablename__ = "innings"
    __table_args__ = (
        UniqueConstraint("match_id", "number"),
        CheckConstraint("number in (1, 2)", name="number"),
        CheckConstraint("scheduled_overs between 1 and 20", name="scheduled_overs"),
        CheckConstraint("allowance_seconds >= 0", name="allowance"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    match_id: Mapped[int] = mapped_column(ForeignKey("matches.id"))
    number: Mapped[int]
    batting_team: Mapped[str]
    bowling_team: Mapped[str]
    scheduled_overs: Mapped[int]
    allowance_seconds: Mapped[int]  # extra time granted by the umpires
    replay_start_seconds: Mapped[int]  # where the first ball is in the replay
    complete: Mapped[bool]  # drafts are never shown publicly
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    match: Mapped[MatchRow] = relationship(back_populates="innings")
    overs: Mapped[list["OverRow"]] = relationship(
        cascade="all, delete-orphan", order_by="OverRow.number"
    )


class OverRow(Base):
    __tablename__ = "overs"
    __table_args__ = (
        CheckConstraint("number between 1 and 20", name="number"),
        CheckConstraint("start_seconds >= 0 and end_seconds > start_seconds", name="times"),
        CheckConstraint("bowler_type in ('pace', 'spin')", name="bowler_type"),
        CheckConstraint("wickets between 0 and 10", name="wickets"),
    )

    innings_id: Mapped[int] = mapped_column(
        ForeignKey("innings.id", ondelete="CASCADE"), primary_key=True
    )
    number: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    bowler: Mapped[str | None]
    bowler_type: Mapped[str | None]
    start_seconds: Mapped[int]
    end_seconds: Mapped[int]
    wickets: Mapped[int]

    delays: Mapped[list["DelayRow"]] = relationship(
        cascade="all, delete-orphan", order_by="DelayRow.start_seconds"
    )


class DelayRow(Base):
    """A stoppage during an over, or in the gap straight after it."""

    __tablename__ = "delays"
    __table_args__ = (
        ForeignKeyConstraint(
            ["innings_id", "over_number"],
            ["overs.innings_id", "overs.number"],
            ondelete="CASCADE",
        ),
        CheckConstraint("type in ('wicket', 'review', 'timeout', 'injury', 'other')", name="type"),
        CheckConstraint("start_seconds >= 0 and seconds > 0", name="times"),
    )

    innings_id: Mapped[int] = mapped_column(primary_key=True)
    over_number: Mapped[int] = mapped_column(primary_key=True)
    start_seconds: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str]
    seconds: Mapped[int]


class WeatherRow(Base):
    """Hourly Open-Meteo values. Dew is estimated from these; nobody measures it."""

    __tablename__ = "weather"

    match_id: Mapped[int] = mapped_column(ForeignKey("matches.id"), primary_key=True)
    hour: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    temperature_c: Mapped[float]
    humidity_percent: Mapped[float]
    dew_point_c: Mapped[float]


class PenaltyRow(Base):
    """Official over-rate penalties: a sanity check only, never training data."""

    __tablename__ = "penalties"

    id: Mapped[int] = mapped_column(primary_key=True)
    innings_id: Mapped[int] = mapped_column(ForeignKey("innings.id"), index=True)
    detail: Mapped[str]
    source_url: Mapped[str]


class ModelRunRow(Base):
    __tablename__ = "model_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    model: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    is_sample: Mapped[bool]
    settings: Mapped[dict[str, Any]] = mapped_column(JSONB)
    metrics: Mapped[dict[str, Any]] = mapped_column(JSONB)


@lru_cache
def engine() -> Engine | None:
    url = get_settings().database()
    if url is None:
        return None
    return create_engine(url, pool_pre_ping=True, connect_args={"connect_timeout": 5})


def session() -> Iterator[Session]:
    bind = engine()
    if bind is None:
        raise HTTPException(503, "No database is set up on this server")
    with Session(bind) as s, s.begin():
        yield s
