"""Manage the single installation administrator in a private env file."""
import argparse
from contextlib import contextmanager
import fcntl
from getpass import GetPassWarning, getpass
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import tempfile
import warnings

from passlib.hash import pbkdf2_sha256
ENV_FILE = Path(__file__).resolve().with_name(".env")

KEYS = ("ADMIN_USERNAME", "ADMIN_PASSWORD_HASH", "JWT_SECRET_KEY")
NAME = re.compile(r"[A-Za-z0-9_.-]{1,128}\Z")
ASSIGNMENT = re.compile(r"([A-Za-z_][A-Za-z0-9_]*)=(.*)\Z")


class PrivateArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "Invalid arguments. Use --help for usage.\n")


class SetupError(Exception):
    """An operator-facing message containing no secret values."""


def parse_file(path):
    if path.is_symlink():
        raise SetupError("Use a regular private configuration file.")
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except FileNotFoundError:
        return [], {}
    with os.fdopen(fd, "r", encoding="utf-8") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise SetupError("Use a regular private configuration file.")
        lines = source.read().splitlines()
    values = {}
    for line in lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        match = ASSIGNMENT.fullmatch(line)
        if not match:
            raise SetupError("Malformed env file. Repair it from a private backup first.")
        key, value = match.groups()
        if key in KEYS:
            if key in values:
                raise SetupError("Duplicate administrator settings. Repair the file first.")
            values[key] = value.strip().strip("\"'")
    return lines, values


def validate(values):
    try:
        valid = (NAME.fullmatch(values.get("ADMIN_USERNAME", ""))
                 and len(values.get("JWT_SECRET_KEY", "").encode()) >= 32
                 and pbkdf2_sha256.from_string(values.get("ADMIN_PASSWORD_HASH", "")).checksum)
    except (ValueError, TypeError):
        valid = False
    if not valid:
        raise SetupError("Administrator configuration is incomplete or invalid. Restore a valid private configuration first.")


def overrides():
    return [key for key in KEYS if key in os.environ]


@contextmanager
def locked(path):
    # All utility writers lock the directory before reading or replacing the file.
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def write_file(path, lines, values):
    kept = []
    for line in lines:
        match = ASSIGNMENT.fullmatch(line)
        if not match or match.group(1) not in KEYS:
            kept.append(line)
    kept.extend(f"{key}={values[key]}" for key in KEYS)
    fd, name = tempfile.mkstemp(prefix=".admin-", dir=path.parent)
    temporary = Path(name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            output.write("\n".join(kept) + "\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        temporary.unlink(missing_ok=True)


def change(path, action, username=None, password=None):
    if overrides():
        raise SetupError("Administrator environment overrides are set. Update the owning secret manager or unset those variables before editing the file.")
    if username is not None and not NAME.fullmatch(username):
        raise SetupError("Username must contain 1–128 letters, digits, dots, underscores or hyphens.")
    if action in ("init", "reset-password") and (password is None or len(password) < 12 or not password.strip()):
        raise SetupError("Use a password of at least 12 characters.")
    with locked(path):
        lines, values = parse_file(path)
        if action == "init":
            if values:
                raise SetupError("Administrator settings already exist. Use a recovery command.")
            values = {"ADMIN_USERNAME": username or "admin",
                      "ADMIN_PASSWORD_HASH": pbkdf2_sha256.using(rounds=600000).hash(password),
                      "JWT_SECRET_KEY": secrets.token_hex(32)}
        else:
            validate(values)
            if action == "reset-password":
                values["ADMIN_PASSWORD_HASH"] = pbkdf2_sha256.using(rounds=600000).hash(password)
            elif action == "set-username":
                if username is None:
                    raise SetupError("Provide a username.")
                values["ADMIN_USERNAME"] = username
            elif action != "rotate-key":
                raise SetupError("Unknown action.")
            values["JWT_SECRET_KEY"] = secrets.token_hex(32)
        write_file(path, lines, values)


def status(path):
    _, values = parse_file(path)
    if values:
        validate(values)
    return {"configured": bool(values), "username": values.get("ADMIN_USERNAME"),
            "environment_overrides": overrides()}


def hidden_password():
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", GetPassWarning)
            print("Admin password must be at least 12 characters (minimum 12 characters; typing is hidden).", flush=True)
            password = getpass("New admin password: ")
            confirmation = getpass("Confirm password: ")
    except (GetPassWarning, EOFError):
        raise SetupError("A secure terminal is required for password entry.") from None
    if password != confirmation:
        raise SetupError("Passwords did not match. Nothing was changed.")
    return password


def main():
    parser = PrivateArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=ENV_FILE)
    commands = parser.add_subparsers(dest="action")
    init = commands.add_parser("init", help="Create credentials when absent")
    init.add_argument("--username", default="admin")
    commands.add_parser("status", help="Show configuration status")
    commands.add_parser("reset-password", help="Recover access and invalidate sessions")
    rename = commands.add_parser("set-username", help="Change username and invalidate sessions")
    rename.add_argument("username")
    commands.add_parser("rotate-key", help="Invalidate all existing sessions")
    args = parser.parse_args()
    action = args.action or "init"
    try:
        if action == "status":
            result = status(args.env_file)
            print("Configured:", result["configured"])
            print("File username:", result["username"] or "(absent)")
            print("Environment overrides:", ", ".join(result["environment_overrides"]) or "none")
            return
        if action != "init":
            if input("This invalidates existing sessions. Type yes to continue: ") != "yes":
                raise SetupError("Cancelled. Nothing was changed.")
        password = hidden_password() if action in ("init", "reset-password") else None
        change(args.env_file, action, getattr(args, "username", None), password)
        print("Administrator configuration saved. Reload configuration on all application instances.")
    except SetupError as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(1) from None
    except (OSError, ValueError, UnicodeError, EOFError, KeyboardInterrupt):
        print("Configuration operation failed or was interrupted. Check the private file and permissions before retrying.",
              file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
