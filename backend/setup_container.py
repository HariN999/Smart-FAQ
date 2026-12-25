"""Interactive container setup and lifecycle utility for IntelliFAQ Docker installs.

Reuses setup_admin.py for password hashing, JWT secret generation, validation,
and atomic file writes. Splits secrets into least-privilege directories:
  <config-dir>/admin/admin.env  (mode 0600, UID/GID 10001 — app only)
  <config-dir>/mongo/mongo.env  (mode 0600, UID/GID 0     — mongo & maintenance only)
"""
import argparse
from contextlib import contextmanager
import fcntl
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import tempfile

import setup_admin

APP_UID = 10001
APP_GID = 10001
DEFAULT_MONGO_USER = "intellifaq"
DEFAULT_MONGO_HOST = "mongo"
DEFAULT_MONGO_DB = "intellifaq"
MONGO_KEYS = ("MONGO_INITDB_ROOT_USERNAME", "MONGO_INITDB_ROOT_PASSWORD", "INTELLIFAQ_INSTALL_ID")
SAFE_TOKEN = re.compile(r"[A-Za-z0-9_.-]{1,128}\Z")
HEX_SECRET = re.compile(r"[0-9a-f]{32,128}\Z")
DB_NAME = re.compile(r"[A-Za-z0-9_-]{1,64}\Z")


class ContainerSetupError(setup_admin.SetupError):
    """Safe operator-facing setup error containing no secret values."""


def _secure_dir(path: Path, uid: int, gid: int, mode: int = 0o700) -> None:
    if path.is_symlink():
        raise ContainerSetupError(f"Refusing symlink directory: {path}")
    path.mkdir(parents=True, exist_ok=True)
    os.chmod(path, mode)
    if os.geteuid() == 0:
        os.chown(path, uid, gid)


def _fsync_dir(path: Path) -> None:
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _ensure_owner(path: Path, uid: int, gid: int, mode: int = 0o600) -> None:
    os.chmod(path, mode)
    if os.geteuid() == 0:
        os.chown(path, uid, gid)


def _atomic_write(path: Path, content: str, uid: int, gid: int) -> None:
    if path.is_symlink():
        raise ContainerSetupError(f"Refusing symlink configuration file: {path}")
    fd, name = tempfile.mkstemp(prefix=".tmp-", dir=path.parent)
    tmp = Path(name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        _ensure_owner(tmp, uid, gid, 0o600)
        os.replace(tmp, path)
        _fsync_dir(path.parent)
    finally:
        tmp.unlink(missing_ok=True)


def _parse_mongo_env(path: Path) -> dict[str, str]:
    if path.is_symlink():
        raise ContainerSetupError(f"Use a regular file for {path}.")
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except FileNotFoundError:
        return {}
    with os.fdopen(fd, "r", encoding="utf-8") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ContainerSetupError(f"Use a regular file for {path}.")
        lines = source.read().splitlines()
    values: dict[str, str] = {}
    for line in lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        match = setup_admin.ASSIGNMENT.fullmatch(line)
        if not match:
            raise ContainerSetupError("Malformed MongoDB configuration file. Restore it from a backup.")
        key, val = match.groups()
        if key in MONGO_KEYS:
            if key in values:
                raise ContainerSetupError("Duplicate MongoDB settings found. Repair the file from a backup.")
            values[key] = val.strip()
    if values:
        if (
            not SAFE_TOKEN.fullmatch(values.get("MONGO_INITDB_ROOT_USERNAME", ""))
            or not values.get("MONGO_INITDB_ROOT_PASSWORD", "")
            or not re.fullmatch(r"[A-Za-z0-9_.-]{16,128}", values["MONGO_INITDB_ROOT_PASSWORD"])
        ):
            raise ContainerSetupError("MongoDB configuration is incomplete or invalid. Restore it from a backup.")
    return values


def _parse_admin_env(path: Path) -> tuple[list[str], dict[str, str]]:
    if path.is_symlink():
        raise ContainerSetupError(f"Use a regular file for {path}.")
    lines, values = setup_admin.parse_file(path)
    if values:
        setup_admin.validate(values)
    return lines, values


def _has_existing_db_data(mongo_data_dir: Path | None) -> bool:
    if mongo_data_dir is None or not mongo_data_dir.is_dir():
        return False
    try:
        return any(mongo_data_dir.iterdir())
    except PermissionError:
        raise ContainerSetupError(
            f"Cannot inspect database volume ({mongo_data_dir}). Refusing unsafe reinitialization."
        ) from None


@contextmanager
def _setup_lock(config_dir: Path):
    lock_path = config_dir / ".setup.lock"
    if lock_path.is_symlink():
        raise ContainerSetupError("Refusing symlink lock file.")
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ContainerSetupError(
                "Another setup operation is currently running. Wait for it to finish and retry."
            ) from None
        yield
    finally:
        os.close(fd)


def _prompt_username(default: str = "admin") -> str:
    raw = input(f"Admin username [{default}]: ").strip()
    username = raw or default
    if not setup_admin.NAME.fullmatch(username):
        raise ContainerSetupError("Username must contain 1-128 letters, digits, dots, underscores or hyphens.")
    return username


def _validate_mongo_uri(uri: str) -> str:
    if not re.fullmatch(r"mongodb(?:\+srv)?://\S+", uri.strip()):
        raise ContainerSetupError("Provide a valid mongodb:// or mongodb+srv:// URI without spaces.")
    return uri.strip()


def _set_env_kv(path: Path, key: str, value: str, uid: int, gid: int) -> None:
    lines = path.read_text(encoding="utf-8").splitlines() if path.is_file() else []
    kept = [
        line for line in lines
        if not (m := setup_admin.ASSIGNMENT.fullmatch(line)) or m.group(1) != key
    ]
    kept.append(f"{key}={value}")
    _atomic_write(path, "\n".join(kept) + "\n", uid, gid)


def _ensure_install_identity(config_dir: Path, install_root: Path | None) -> str:
    """Persist a stable non-secret COMPOSE_PROJECT_NAME so relocating the directory keeps its DB."""
    id_file = config_dir / "install-id"
    if id_file.is_symlink():
        raise ContainerSetupError("Refusing symlink installation ID file.")
    if id_file.is_file():
        install_id = id_file.read_text(encoding="utf-8").strip()
        if not SAFE_TOKEN.fullmatch(install_id):
            raise ContainerSetupError("Malformed config/install-id file. Restore it from backup.")
    else:
        install_id = f"intellifaq-{secrets.token_hex(4)}"
        if install_root is not None and (install_root / ".env").is_file():
            existing_env = (install_root / ".env").read_text(encoding="utf-8")
            match = re.search(r"^COMPOSE_PROJECT_NAME=([A-Za-z0-9_.-]+)$", existing_env, re.MULTILINE)
            if match:
                install_id = match.group(1)
        _atomic_write(id_file, install_id + "\n", 0, 0)
        os.chmod(id_file, 0o644)

    if install_root is not None and install_root.is_dir():
        dotenv = install_root / ".env"
        if dotenv.is_symlink():
            raise ContainerSetupError("Refusing symlink .env file.")
        if dotenv.is_file():
            lines = dotenv.read_text(encoding="utf-8").splitlines()
            existing = None
            for line in lines:
                m = setup_admin.ASSIGNMENT.fullmatch(line)
                if m and m.group(1) == "COMPOSE_PROJECT_NAME":
                    existing = m.group(2).strip()
                    break
            if existing is None:
                _atomic_write(dotenv, "\n".join([*lines, f"COMPOSE_PROJECT_NAME={install_id}"]) + "\n", 0, 0)
                os.chmod(dotenv, 0o644)
            elif existing != install_id:
                raise ContainerSetupError(
                    f"Installation identity mismatch: .env uses {existing}, but config/install-id is {install_id}. "
                    "Restore matching .env or config/ before continuing."
                )
        else:
            _atomic_write(dotenv, f"COMPOSE_PROJECT_NAME={install_id}\n", 0, 0)
            os.chmod(dotenv, 0o644)
    return install_id


def run_init(
    config_dir: Path,
    *,
    install_root: Path | None = None,
    mongo_data_dir: Path | None = None,
    backups_dir: Path | None = None,
    external: bool = False,
    mongo_host: str = DEFAULT_MONGO_HOST,
    mongo_db: str = DEFAULT_MONGO_DB,
    username: str | None = None,
    password: str | None = None,
    external_uri: str | None = None,
) -> str:
    if not DB_NAME.fullmatch(mongo_db):
        raise ContainerSetupError("Database name must use letters, digits, underscores or hyphens.")
    if not SAFE_TOKEN.fullmatch(mongo_host):
        raise ContainerSetupError("MongoDB host contains invalid characters.")

    admin_dir = config_dir / "admin"
    mongo_dir = config_dir / "mongo"
    admin_env = admin_dir / "admin.env"
    mongo_env = mongo_dir / "mongo.env"

    _secure_dir(config_dir, 0, 0, 0o700)
    with _setup_lock(config_dir):
        admin_lines, admin_values = _parse_admin_env(admin_env)
        mongo_values = {} if external else _parse_mongo_env(mongo_env)

        # Already fully configured — ensure .env matches install-id if relocated, refuse to overwrite secrets.
        if admin_values and (external or mongo_values):
            install_id = _ensure_install_identity(config_dir, install_root)
            _set_env_kv(admin_env, "INTELLIFAQ_INSTALL_ID", install_id, APP_UID, APP_GID)
            if not external and mongo_env.is_file():
                _set_env_kv(mongo_env, "INTELLIFAQ_INSTALL_ID", install_id, 0, 0)
            return f"already_configured:{admin_values['ADMIN_USERNAME']}"

        # Inconsistent partial state: admin.env exists without mongo.env.
        if admin_values and not external and not mongo_values:
            raise ContainerSetupError(
                "Partial configuration detected: config/admin/admin.env exists, "
                "but config/mongo/mongo.env is missing. Restore config/mongo/mongo.env "
                "from your backup instead of reinitializing."
            )

        # Unsafe reinitialization guard: database volume already populated without mongo.env.
        if not external and not mongo_values and _has_existing_db_data(mongo_data_dir):
            raise ContainerSetupError(
                "Existing MongoDB data was detected, but config/mongo/mongo.env is missing. "
                "Refusing to generate mismatched credentials. Restore your matching config backup."
            )

        # Prompt before writing anything so Ctrl+C leaves disk untouched.
        chosen_user = username if username is not None else _prompt_username("admin")
        if not setup_admin.NAME.fullmatch(chosen_user):
            raise ContainerSetupError("Username must contain 1-128 letters, digits, dots, underscores or hyphens.")
        chosen_password = password if password is not None else setup_admin.hidden_password()
        if len(chosen_password) < 12 or not chosen_password.strip():
            raise ContainerSetupError("Use a password of at least 12 characters.")

        if external:
            uri = external_uri if external_uri is not None else input("MongoDB URI (mongodb://...): ").strip()
            uri = _validate_mongo_uri(uri)
        else:
            _secure_dir(mongo_dir, 0, 0, 0o700)
            if not mongo_values:
                mongo_values = {
                    "MONGO_INITDB_ROOT_USERNAME": DEFAULT_MONGO_USER,
                    "MONGO_INITDB_ROOT_PASSWORD": secrets.token_hex(32),
                }
                content = (
                    f"MONGO_INITDB_ROOT_USERNAME={mongo_values['MONGO_INITDB_ROOT_USERNAME']}\n"
                    f"MONGO_INITDB_ROOT_PASSWORD={mongo_values['MONGO_INITDB_ROOT_PASSWORD']}\n"
                )
                _atomic_write(mongo_env, content, 0, 0)
            uri = (
                f"mongodb://{mongo_values['MONGO_INITDB_ROOT_USERNAME']}:"
                f"{mongo_values['MONGO_INITDB_ROOT_PASSWORD']}@{mongo_host}:27017/{mongo_db}?authSource=admin"
            )

        _secure_dir(admin_dir, APP_UID, APP_GID, 0o700)
        # Preserve any non-admin settings if a partial file existed; ensure MONGODB_URI is written once.
        kept = [
            line for line in admin_lines
            if not setup_admin.ASSIGNMENT.fullmatch(line)
            or setup_admin.ASSIGNMENT.fullmatch(line).group(1) not in (*setup_admin.KEYS, "MONGODB_URI")
        ]
        # Write placeholder MONGODB_URI first, then delegate credential creation to setup_admin.change().
        _atomic_write(admin_env, "\n".join([*kept, f"MONGODB_URI={uri}"]) + "\n", APP_UID, APP_GID)
        setup_admin.change(admin_env, "init", username=chosen_user, password=chosen_password)
        _ensure_owner(admin_env, APP_UID, APP_GID, 0o600)

        install_id = _ensure_install_identity(config_dir, install_root)
        _set_env_kv(admin_env, "INTELLIFAQ_INSTALL_ID", install_id, APP_UID, APP_GID)
        if not external and mongo_env.is_file():
            _set_env_kv(mongo_env, "INTELLIFAQ_INSTALL_ID", install_id, 0, 0)
        if backups_dir is not None:
            _secure_dir(backups_dir, 0, 0, 0o700)

        return f"initialized:{install_id}"


def run_status(config_dir: Path, install_root: Path | None = None) -> dict:
    admin_env = config_dir / "admin" / "admin.env"
    mongo_env = config_dir / "mongo" / "mongo.env"
    id_file = config_dir / "install-id"
    admin_status = setup_admin.status(admin_env)
    mongo_values = _parse_mongo_env(mongo_env)
    install_id = id_file.read_text(encoding="utf-8").strip() if id_file.is_file() else None
    dotenv_present = bool(install_root and (install_root / ".env").is_file())
    return {
        "install_id": install_id,
        "dotenv_present": dotenv_present,
        "admin_configured": admin_status["configured"],
        "admin_username": admin_status["username"],
        "mongo_configured": bool(mongo_values),
        "environment_overrides": admin_status["environment_overrides"],
    }


def run_admin_action(config_dir: Path, action: str, username: str | None = None) -> None:
    admin_env = config_dir / "admin" / "admin.env"
    _secure_dir(config_dir, 0, 0, 0o700)
    with _setup_lock(config_dir):
        _, values = _parse_admin_env(admin_env)
        if not values:
            raise ContainerSetupError("Administrator is not configured yet. Run: docker compose run --rm setup")
        if input("This invalidates existing sessions. Type yes to continue: ") != "yes":
            raise ContainerSetupError("Cancelled. Nothing was changed.")
        password = setup_admin.hidden_password() if action == "reset-password" else None
        setup_admin.change(admin_env, action, username=username, password=password)
        _ensure_owner(admin_env, APP_UID, APP_GID, 0o600)


def main(argv=None) -> None:
    parser = setup_admin.PrivateArgumentParser(description=__doc__)
    parser.add_argument("--config-dir", type=Path, default=Path("/config"))
    parser.add_argument("--install-root", type=Path, default=Path("/install-root"))
    parser.add_argument("--mongo-data-dir", type=Path, default=Path("/mongo-data"))
    parser.add_argument("--backups-dir", type=Path, default=Path("/backups"))
    parser.add_argument("--external", action="store_true", help="Configure against an external MongoDB URI.")
    commands = parser.add_subparsers(dest="action")
    init = commands.add_parser("init", help="Initialize credentials when absent")
    init.add_argument("--username", default=None)
    commands.add_parser("status", help="Show non-secret configuration status")
    commands.add_parser("reset-password", help="Reset administrator password and invalidate sessions")
    rename = commands.add_parser("set-username", help="Change administrator username and invalidate sessions")
    rename.add_argument("username")
    commands.add_parser("rotate-key", help="Rotate JWT signing key and invalidate sessions")
    args = parser.parse_args(argv)
    action = args.action or "init"
    try:
        if action == "status":
            info = run_status(args.config_dir, args.install_root if args.install_root.is_dir() else None)
            print("Installation ID:", info["install_id"] or "(absent)")
            print("Admin configured:", info["admin_configured"])
            print("Admin username:", info["admin_username"] or "(absent)")
            print("Bundled MongoDB configured:", info["mongo_configured"])
            print("Environment overrides:", ", ".join(info["environment_overrides"]) or "none")
            if info["install_id"] and args.install_root.is_dir() and not info["dotenv_present"]:
                print(f"Warning: .env missing. Restore COMPOSE_PROJECT_NAME={info['install_id']} in .env before starting.")
            return
        if action == "init":
            result = run_init(
                args.config_dir,
                install_root=args.install_root if args.install_root.is_dir() else None,
                mongo_data_dir=None if args.external else args.mongo_data_dir,
                backups_dir=args.backups_dir,
                external=args.external,
                username=getattr(args, "username", None),
            )
            if result.startswith("already_configured:"):
                user = result.split(":", 1)[1]
                print(f"IntelliFAQ is already configured (admin user: {user}). Nothing changed.")
                print("Use 'status', 'reset-password', 'set-username', or 'rotate-key' to manage credentials.")
                return
            install_id = result.split(":", 1)[1]
            print("Setup complete.")
            print(f"  Installation ID: {install_id} (saved to .env and config/install-id)")
            print("  Admin config:    ./config/admin/admin.env (mode 0600, UID 10001)")
            if not args.external:
                print("  MongoDB config:  ./config/mongo/mongo.env (mode 0600)")
            print("  Backups dir:     ./backups (mode 0700)")
            print("Start IntelliFAQ with: docker compose up -d --wait")
            print("Keep ./config and .env together if moving this directory. Back up ./config separately.")
            return
        run_admin_action(args.config_dir, action, getattr(args, "username", None))
        print("Administrator configuration updated. Restart app with: docker compose restart app")
    except setup_admin.SetupError as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(1) from None
    except (OSError, ValueError, UnicodeError, EOFError, KeyboardInterrupt):
        print("Setup failed or was interrupted. Check permissions and existing files before retrying.", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
