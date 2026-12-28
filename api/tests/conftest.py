"""Tests never read the developer's own database: everything below is set before the app loads."""

import os
import secrets
from collections.abc import Iterator

import pytest

TEST_DATABASE = os.environ.get("OVERCLOCK_TEST_DATABASE_URL")
if TEST_DATABASE and not TEST_DATABASE.endswith("_test"):
    raise SystemExit("The test database's name must end in _test, because tests wipe it.")

PASSWORD = secrets.token_urlsafe(16)

from overclock.auth import hash_password  # noqa: E402

os.environ |= {
    "OVERCLOCK_DATABASE_URL": TEST_DATABASE or "postgresql://nobody@localhost:1/none_test",
    "OVERCLOCK_SECRET_KEY": secrets.token_hex(32),
    "OVERCLOCK_PASSWORD_HASH": hash_password(PASSWORD),
    "OVERCLOCK_COOKIE_SECURE": "false",
    "OVERCLOCK_ALLOWED_ORIGINS": '["http://localhost:5173", "http://localhost:4174"]',
}

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from overclock.db import engine  # noqa: E402
from overclock.main import app  # noqa: E402
from overclock.settings import ENV_FILE  # noqa: E402


@pytest.fixture(scope="session")
def migrated() -> None:
    if not TEST_DATABASE:
        pytest.skip("set OVERCLOCK_TEST_DATABASE_URL to run the database tests")
    bind = engine()
    assert bind is not None
    with bind.begin() as db:
        db.execute(text("drop schema public cascade; create schema public"))
    command.upgrade(Config(ENV_FILE.parent / "alembic.ini"), "head")


@pytest.fixture
def client() -> Iterator[TestClient]:
    from overclock.limits import RateLimit

    for route in app.routes:
        for dependency in getattr(route, "dependencies", []):
            if isinstance(dependency.dependency, RateLimit):
                dependency.dependency.calls.clear()
    yield TestClient(app, base_url="http://localhost")


@pytest.fixture
def tagger(client: TestClient, migrated: None) -> TestClient:
    """Signed in, with an empty database."""
    bind = engine()
    assert bind is not None
    with bind.begin() as db:
        db.execute(text("truncate matches cascade"))
    assert client.post("/session", json={"password": PASSWORD}).status_code == 204
    return client
