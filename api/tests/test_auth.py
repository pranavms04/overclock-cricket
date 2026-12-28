import time

import pytest
from fastapi.testclient import TestClient

from overclock import auth
from overclock.settings import Settings, get_settings
from tests.conftest import PASSWORD


def test_sign_in_and_out(client: TestClient) -> None:
    assert client.get("/session").status_code == 401
    response = client.post("/session", json={"password": PASSWORD})
    assert response.status_code == 204
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/session").status_code == 204
    client.post("/session/end")
    assert client.get("/session").status_code == 401


def test_guessing_is_slowed_down(client: TestClient) -> None:
    codes = [client.post("/session", json={"password": f"no{i}"}).status_code for i in range(6)]
    assert codes == [401] * 5 + [429]


@pytest.mark.parametrize("token", ["", ".", "x.y", "9999999999.", "9999999999.é", "½.½"])
def test_forged_sessions_fail(token: str) -> None:
    assert not auth.session_is_valid(get_settings(), token)


def test_sessions_expire_and_end_when_the_password_changes() -> None:
    settings = get_settings()
    assert auth.session_is_valid(settings, auth.new_session(settings))
    old = time.time() - auth.SESSION_SECONDS - 1
    assert not auth.session_is_valid(settings, auth.new_session(settings, now=old))
    changed = Settings(password_hash=auth.hash_password("something else"))
    assert not auth.session_is_valid(changed, auth.new_session(settings))


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/tagger/innings"),
        ("POST", "/tagger/innings"),
        ("PUT", "/tagger/innings/1"),
        ("GET", "/tagger/matches"),
        ("GET", "/tagger/matches/1"),
    ],
)
def test_tagger_needs_sign_in(client: TestClient, method: str, path: str) -> None:
    # A dead database would answer 503, so 401 also shows sign-in is checked first.
    assert client.request(method, path, json={}).status_code in (401, 422)
    assert client.request(method, path).status_code == 401


def test_only_the_site_may_call_from_a_browser(client: TestClient) -> None:
    def allowed(origin: str) -> str | None:
        return client.get("/health", headers={"Origin": origin}).headers.get(
            "access-control-allow-origin"
        )

    assert allowed("http://localhost:5173") == "http://localhost:5173"
    assert allowed("https://evil.example") is None
