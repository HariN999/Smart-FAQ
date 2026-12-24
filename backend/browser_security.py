"""Browser response policies. Authentication remains the responsibility of routes."""
from urllib.parse import urlsplit

from starlette.middleware.cors import CORSMiddleware
from starlette.datastructures import MutableHeaders
from settings import config


def trusted_origins(value: str) -> list[str]:
    """Accept explicit serialized HTTP(S) origins only, with no wildcard or path."""
    origins = []
    for item in value.split(","):
        origin = item.strip()
        if not origin:
            continue
        try:
            parsed = urlsplit(origin)
            port = parsed.port  # Validate the port even when it is not otherwise needed.
        except ValueError as exc:
            raise ValueError("Invalid ADMIN_TRUSTED_ORIGINS entry") from exc
        if (parsed.scheme not in ("http", "https") or not parsed.hostname
                or parsed.username is not None or parsed.password is not None
                or parsed.path or parsed.query or parsed.fragment or "*" in origin
                or any(c.isspace() for c in origin)
                or origin != f"{parsed.scheme}://{parsed.netloc}"
                or parsed.netloc.endswith(":")):
            raise ValueError("ADMIN_TRUSTED_ORIGINS must contain explicit HTTP(S) origins")
        if origin not in origins:
            origins.append(origin)
    return origins


def is_admin(path: str) -> bool:
    return path == "/admin" or path.startswith("/admin/")


class BrowserSecurityMiddleware:
    def __init__(self, app):
        self.app = app
        origins = trusted_origins(config("ADMIN_TRUSTED_ORIGINS", default=""))
        self.admin = CORSMiddleware(app, allow_origins=origins,
                                    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                                    allow_headers=["Authorization", "Content-Type"],
                                    allow_credentials=False)
        # Public requests carry no credentials. Only explicitly public routes use this policy.
        self.public = CORSMiddleware(app, allow_origins=["*"], allow_methods=["GET", "POST"],
                                     allow_headers=["Content-Type"],
                                     expose_headers=["Retry-After"],
                                     allow_credentials=False)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]

        async def secure_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                if is_admin(path):
                    headers["Content-Security-Policy"] = "frame-ancestors 'none'"
                    headers["X-Frame-Options"] = "DENY"
                    headers["Cache-Control"] = "no-store"
                elif path == "/widget" or path.startswith("/widget/"):
                    # Public widgets must be embeddable by independent HTTP(S) sites.
                    headers["Content-Security-Policy"] = "frame-ancestors http: https:"
                headers["X-Content-Type-Options"] = "nosniff"
            await send(message)

        if is_admin(path):
            handler = self.admin
        elif (path == "/ask" or path.startswith("/widget/")
              or (path.startswith("/projects/") and path.endswith("/widget-settings"))):
            handler = self.public
        else:
            handler = self.app
        await handler(scope, receive, secure_send)
