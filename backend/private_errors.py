"""Prevent unexpected request errors from exposing request or connection data."""
import logging

from starlette.responses import JSONResponse

logger = logging.getLogger(__name__)


class PrivateErrorsMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def track(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, track)
        except Exception as exc:
            logger.error("Request failed (%s)", type(exc).__name__)
            if started:
                raise RuntimeError("Response interrupted") from None
            await JSONResponse({"detail": "Request failed."}, status_code=500)(scope, receive, send)
