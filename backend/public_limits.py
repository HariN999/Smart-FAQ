"""Process-local public search limits. Forwarded headers are never consulted."""
from collections import deque
from contextlib import contextmanager
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import HTTPException
from starlette.responses import JSONResponse

MAX_BODY_BYTES = 8192
MAX_QUESTION_CHARS = 1000
MAX_PROJECT_CHARS = 128


class SearchBudget:
    """Sliding request window and bounded simultaneous inference per process."""

    def __init__(self, limit=60, window=60, concurrency=2, clock=monotonic):
        self.limit = limit
        self.window = window
        self.concurrency = concurrency
        self.clock = clock
        self.lock = Lock()
        self.requests = deque()
        self.active = 0

    @contextmanager
    def enter(self):
        with self.lock:
            now = self.clock()
            while self.requests and self.requests[0] <= now - self.window:
                self.requests.popleft()
            if len(self.requests) >= self.limit:
                retry = max(1, ceil(self.requests[0] + self.window - now))
                raise HTTPException(429, "Search rate limit exceeded", headers={"Retry-After": str(retry)})
            if self.active >= self.concurrency:
                raise HTTPException(429, "Search capacity exceeded", headers={"Retry-After": "1"})
            self.requests.append(now)
            self.active += 1
        try:
            yield
        finally:
            with self.lock:
                self.active -= 1


search_budget = SearchBudget()


class AskBodyLimit:
    """Read at most the allowed body size before FastAPI parses JSON."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST" or scope["path"].rstrip("/") != "/ask":
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        length = headers.get(b"content-length")
        if length is not None:
            try:
                size = int(length)
                if size < 0:
                    raise ValueError
            except ValueError:
                return await JSONResponse({"detail": "Invalid Content-Length"}, 400)(scope, receive, send)
            if size > MAX_BODY_BYTES:
                return await JSONResponse({"detail": "Request body too large"}, 413)(scope, receive, send)
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > MAX_BODY_BYTES:
                return await JSONResponse({"detail": "Request body too large"}, 413)(scope, receive, send)
            body.extend(chunk)
            if not message.get("more_body", False):
                break
        delivered = False

        async def replay():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        await self.app(scope, replay, send)
