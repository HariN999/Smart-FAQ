"""Read backend settings with deployment environment variables taking precedence."""
import os
import re
from pathlib import Path

from pydantic import HttpUrl, ValidationError
from starlette.config import Config

def _resolve_env_file() -> Path | None:
    explicit = os.environ.get("INTELLIFAQ_ENV_FILE", "").strip()
    if explicit:
        path = Path(explicit)
        if path.is_symlink():
            raise RuntimeError("INTELLIFAQ_ENV_FILE must reference a regular file, not a symlink.")
        try:
            return path if path.is_file() else None
        except PermissionError:
            raise RuntimeError(
                f"Cannot read INTELLIFAQ_ENV_FILE ({path}). "
                "Check ownership and permissions (expected UID 10001, mode 0600) "
                "or re-run: docker compose run --rm setup"
            ) from None
    default = Path(__file__).resolve().with_name(".env")
    try:
        return default if default.is_file() else None
    except PermissionError:
        raise RuntimeError(f"Cannot read {default}. Check file ownership and permissions.") from None


ENV_FILE = _resolve_env_file()
try:
    config = Config(ENV_FILE, environ=os.environ)
except PermissionError:
    raise RuntimeError(
        f"Cannot read configuration file ({ENV_FILE}). "
        "Check ownership and permissions (expected UID 10001, mode 0600)."
    ) from None


def required(name):
    value = config(name, default="")
    if not value.strip():
        hint = (
            "Run: docker compose run --rm setup"
            if os.environ.get("INTELLIFAQ_ENV_FILE")
            else "Set it in the environment or run python setup_admin.py in backend/."
        )
        raise RuntimeError(f"Missing {name}. {hint}")
    return value


def public_widget_origin():
    value = config("INTELLIFAQ_PUBLIC_WIDGET_ORIGIN", default="")
    if not value:
        return None
    # Accept an origin only. HttpUrl normalizes the host and validates the port.
    if re.fullmatch(r"https://(?:[A-Za-z0-9.-]+|\[[A-Fa-f0-9:.]+\])(?::[0-9]+)?/?", value):
        try:
            return str(HttpUrl(value)).removesuffix("/")
        except ValidationError:
            pass
    raise ValueError("INTELLIFAQ_PUBLIC_WIDGET_ORIGIN must be an HTTPS origin")
