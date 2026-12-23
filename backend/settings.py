"""Read backend settings with deployment environment variables taking precedence."""
import os
import re
from pathlib import Path

from pydantic import HttpUrl, ValidationError
from starlette.config import Config

ENV_FILE = Path(__file__).resolve().with_name(".env")
config = Config(ENV_FILE if ENV_FILE.is_file() else None, environ=os.environ)


def required(name):
    value = config(name, default="")
    if not value.strip():
        raise RuntimeError(f"Missing {name}. Set it in the environment or run python setup_admin.py in backend/.")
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
