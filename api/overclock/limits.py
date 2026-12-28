"""Request limits. Counts live in memory, so they are per server process."""

import time
from collections import deque
from threading import Lock

from fastapi import HTTPException, Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

MAX_BODY_BYTES = 200_000


class RateLimit:
    """At most `each` calls a minute from one address and `total` from everyone."""

    def __init__(self, each: int, total: int) -> None:
        self.each, self.total = each, total
        self.calls: deque[tuple[float, str]] = deque()
        self.lock = Lock()

    def __call__(self, request: Request) -> None:
        now, who = time.monotonic(), request.client.host if request.client else ""
        with self.lock:
            while self.calls and self.calls[0][0] < now - 60:
                self.calls.popleft()
            mine = sum(caller == who for _, caller in self.calls)
            if mine >= self.each or len(self.calls) >= self.total:
                raise HTTPException(
                    429, "Too many requests. Try again in a minute.", {"Retry-After": "60"}
                )
            self.calls.append((now, who))


class BodyLimit:
    """Refuses large bodies, and bodies that do not say how large they are."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = dict(scope["headers"])
            length = headers.get(b"content-length", b"0")
            if b"transfer-encoding" in headers:
                await JSONResponse({"detail": "Send a Content-Length"}, 411)(scope, receive, send)
                return
            if not length.isdigit() or int(length) > MAX_BODY_BYTES:
                await JSONResponse({"detail": "Request too large"}, 413)(scope, receive, send)
                return
        await self.app(scope, receive, send)
