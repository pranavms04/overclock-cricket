"""first tables"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "matches",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("venue", sa.String(), nullable=False),
        sa.Column("played_on", sa.Date(), nullable=False),
        sa.Column("season", sa.String(), nullable=True),
        sa.Column("cricsheet_id", sa.String(), nullable=True),
        sa.Column("is_sample", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_matches")),
        sa.UniqueConstraint("cricsheet_id", name=op.f("uq_matches_cricsheet_id")),
        sa.UniqueConstraint("played_on", "title", name=op.f("uq_matches_played_on_title")),
    )
    op.create_table(
        "model_runs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("model", sa.String(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("is_sample", sa.Boolean(), nullable=False),
        sa.Column("settings", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("metrics", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_model_runs")),
    )
    op.create_table(
        "innings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("batting_team", sa.String(), nullable=False),
        sa.Column("bowling_team", sa.String(), nullable=False),
        sa.Column("scheduled_overs", sa.Integer(), nullable=False),
        sa.Column("allowance_seconds", sa.Integer(), nullable=False),
        sa.Column("replay_start_seconds", sa.Integer(), nullable=False),
        sa.Column("complete", sa.Boolean(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("allowance_seconds >= 0", name=op.f("ck_innings_allowance")),
        sa.CheckConstraint("number in (1, 2)", name=op.f("ck_innings_number")),
        sa.CheckConstraint(
            "scheduled_overs between 1 and 20", name=op.f("ck_innings_scheduled_overs")
        ),
        sa.ForeignKeyConstraint(["match_id"], ["matches.id"], name=op.f("fk_innings_match_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_innings")),
        sa.UniqueConstraint("match_id", "number", name=op.f("uq_innings_match_id_number")),
    )
    op.create_table(
        "scorecards",
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("batting_team", sa.String(), nullable=False),
        sa.Column("bowling_team", sa.String(), nullable=False),
        sa.Column("target_overs", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["match_id"], ["matches.id"], name=op.f("fk_scorecards_match_id")),
        sa.PrimaryKeyConstraint("match_id", "number", name=op.f("pk_scorecards")),
    )
    op.create_table(
        "weather",
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("hour", sa.DateTime(timezone=True), nullable=False),
        sa.Column("temperature_c", sa.Double(), nullable=False),
        sa.Column("humidity_percent", sa.Double(), nullable=False),
        sa.Column("dew_point_c", sa.Double(), nullable=False),
        sa.ForeignKeyConstraint(["match_id"], ["matches.id"], name=op.f("fk_weather_match_id")),
        sa.PrimaryKeyConstraint("match_id", "hour", name=op.f("pk_weather")),
    )
    op.create_table(
        "overs",
        sa.Column("innings_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("bowler", sa.String(), nullable=True),
        sa.Column("bowler_type", sa.String(), nullable=True),
        sa.Column("start_seconds", sa.Integer(), nullable=False),
        sa.Column("end_seconds", sa.Integer(), nullable=False),
        sa.Column("wickets", sa.Integer(), nullable=False),
        sa.CheckConstraint("bowler_type in ('pace', 'spin')", name=op.f("ck_overs_bowler_type")),
        sa.CheckConstraint("number between 1 and 20", name=op.f("ck_overs_number")),
        sa.CheckConstraint(
            "start_seconds >= 0 and end_seconds > start_seconds", name=op.f("ck_overs_times")
        ),
        sa.CheckConstraint("wickets between 0 and 10", name=op.f("ck_overs_wickets")),
        sa.ForeignKeyConstraint(
            ["innings_id"], ["innings.id"], name=op.f("fk_overs_innings_id"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("innings_id", "number", name=op.f("pk_overs")),
    )
    op.create_table(
        "penalties",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("innings_id", sa.Integer(), nullable=False),
        sa.Column("detail", sa.String(), nullable=False),
        sa.Column("source_url", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(
            ["innings_id"], ["innings.id"], name=op.f("fk_penalties_innings_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_penalties")),
    )
    op.create_index(op.f("ix_penalties_innings_id"), "penalties", ["innings_id"], unique=False)
    op.create_table(
        "scorecard_overs",
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("innings_number", sa.Integer(), nullable=False),
        sa.Column("over_number", sa.Integer(), nullable=False),
        sa.Column("bowler", sa.String(), nullable=False),
        sa.Column("balls", sa.Integer(), nullable=False),
        sa.Column("runs", sa.Integer(), nullable=False),
        sa.Column("wickets", sa.Integer(), nullable=False),
        sa.Column("reviews", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["match_id", "innings_number"],
            ["scorecards.match_id", "scorecards.number"],
            name=op.f("fk_scorecard_overs_match_id_innings_number"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "match_id", "innings_number", "over_number", name=op.f("pk_scorecard_overs")
        ),
    )
    op.create_table(
        "delays",
        sa.Column("innings_id", sa.Integer(), nullable=False),
        sa.Column("over_number", sa.Integer(), nullable=False),
        sa.Column("start_seconds", sa.Integer(), nullable=False),
        sa.Column("type", sa.String(), nullable=False),
        sa.Column("seconds", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "type in ('wicket', 'review', 'timeout', 'injury', 'other')",
            name=op.f("ck_delays_type"),
        ),
        sa.CheckConstraint("start_seconds >= 0 and seconds > 0", name=op.f("ck_delays_times")),
        sa.ForeignKeyConstraint(
            ["innings_id", "over_number"],
            ["overs.innings_id", "overs.number"],
            name=op.f("fk_delays_innings_id_over_number"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "innings_id", "over_number", "start_seconds", name=op.f("pk_delays")
        ),
    )


def downgrade() -> None:
    op.drop_table("delays")
    op.drop_table("scorecard_overs")
    op.drop_index(op.f("ix_penalties_innings_id"), table_name="penalties")
    op.drop_table("penalties")
    op.drop_table("overs")
    op.drop_table("weather")
    op.drop_table("scorecards")
    op.drop_table("innings")
    op.drop_table("model_runs")
    op.drop_table("matches")
