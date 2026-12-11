"""Read backend settings with deployment environment variables taking precedence."""
import os
from pathlib import Path

from starlette.config import Config

ENV_FILE = Path(__file__).resolve().with_name(".env")
config = Config(ENV_FILE if ENV_FILE.is_file() else None, environ=os.environ)


def required(name):
    value = config(name, default="")
    if not value.strip():
        raise RuntimeError(f"Missing {name}. Set it in the environment or run python setup_admin.py in backend/.")
    return value
