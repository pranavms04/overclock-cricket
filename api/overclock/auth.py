"""Sign-in for the one tagger account: a hashed password and a signed, expiring cookie."""

import hashlib
import hmac
import secrets
import time
from typing import Annotated

from fastapi import Depends, HTTPException, Request

from overclock.settings import Settings, get_settings

COOKIE = "overclock_session"
SESSION_SECONDS = 12 * 60 * 60

# One of the OWASP-recommended scrypt settings; uses about 32 MB per attempt.
_N, _R, _P = 2**15, 8, 3


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(
        password.encode(), salt=salt, n=_N, r=_R, p=_P, maxmem=64 * 1024 * 1024, dklen=32
    )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}:{_scrypt(password, salt).hex()}"


def check_password(password: str, stored: str) -> bool:
    salt, _, digest = stored.partition(":")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), digest)


def _sign(settings: Settings, expires: str) -> str | None:
    if not settings.secret_key or not settings.password_hash:
        return None
    # The password hash is part of the key, so changing the password ends every session.
    key = settings.secret_key.get_secret_value() + settings.password_hash.get_secret_value()
    return hmac.new(key.encode(), expires.encode(), hashlib.sha256).hexdigest()


def new_session(settings: Settings, now: float | None = None) -> str:
    expires = str(int((time.time() if now is None else now) + SESSION_SECONDS))
    signature = _sign(settings, expires)
    if signature is None:
        raise HTTPException(503, "Sign-in is not set up on this server")
    return f"{expires}.{signature}"


def session_is_valid(settings: Settings, token: str) -> bool:
    expires, _, signature = token.partition(".")
    expected = _sign(settings, expires)
    if expected is None or not hmac.compare_digest(expected.encode(), signature.encode()):
        return False
    return int(expires) > time.time()


def signed_in(request: Request, settings: Annotated[Settings, Depends(get_settings)]) -> None:
    if not session_is_valid(settings, request.cookies.get(COOKIE, "")):
        raise HTTPException(401, "Sign in first")
