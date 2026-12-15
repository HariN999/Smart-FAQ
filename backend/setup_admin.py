"""Create local admin settings or replace the password without printing credentials."""
import secrets
from getpass import getpass
from pathlib import Path
from tempfile import NamedTemporaryFile

from passlib.hash import pbkdf2_sha256

from settings import ENV_FILE


def save_password(password, path=ENV_FILE):
    if not password.strip():
        raise ValueError("Password cannot be blank.")
    if path.is_symlink():
        raise ValueError("Use a regular file for backend/.env.")
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    values = {
        "ADMIN_USERNAME": "admin",
        "ADMIN_PASSWORD_HASH": pbkdf2_sha256.using(rounds=600000).hash(password),
        "JWT_SECRET_KEY": secrets.token_hex(32),
    }
    kept = []
    for line in lines:
        key, separator, value = line.partition("=")
        key = key.strip()
        if separator and key in values:
            if key != "ADMIN_PASSWORD_HASH" and value.strip() not in ("", "''", '""'):
                values[key] = value.strip()
        else:
            kept.append(line)
    kept.extend(f"{key}={value}" for key, value in values.items())

    # A same-directory temporary file keeps permissions private and replacement atomic.
    output = NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                 prefix=".env.", delete=False)
    temporary = Path(output.name)
    try:
        with output:
            output.write("\n".join(kept) + "\n")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=ENV_FILE)
    args = parser.parse_args()
    password = getpass("New admin password: ")
    if not password.strip() or password != getpass("Confirm password: "):
        raise SystemExit("Passwords must match and cannot be blank. Settings were not saved.")
    save_password(password, args.env_file)
    print("Saved admin settings. Restart the API to use them.")
