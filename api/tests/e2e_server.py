"""Real API on a freshly wiped test database, for web/e2e-api. Run by Playwright, not pytest."""

import os

import uvicorn

from tests.conftest import TEST_DATABASE  # also points the app at the test database

if not TEST_DATABASE:
    raise SystemExit("Set OVERCLOCK_TEST_DATABASE_URL to run these tests.")

from alembic import command
from alembic.config import Config
from sqlalchemy import text

from overclock.auth import hash_password
from overclock.db import engine
from overclock.settings import ENV_FILE, get_settings
from tests.test_tagger import load_cricsheet

os.environ["OVERCLOCK_PASSWORD_HASH"] = hash_password(os.environ["E2E_PASSWORD"])
get_settings.cache_clear()

bind = engine()
assert bind is not None
with bind.begin() as db:
    db.execute(text("drop schema public cascade; create schema public"))
command.upgrade(Config(ENV_FILE.parent / "alembic.ini"), "head")
load_cricsheet()

uvicorn.run("overclock.main:app", host="127.0.0.1", port=8001, log_level="warning")
