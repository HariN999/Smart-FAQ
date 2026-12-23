"""Prepare private, disposable local staging secrets and client certificates."""
import argparse
import os
from pathlib import Path
import secrets
import subprocess
import sys


def openssl(*args):
    subprocess.run(["openssl", *map(str, args)], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def prepare(directory):
    os.umask(0o077)
    # Refuse existing directories, including symlinks.
    directory.mkdir(mode=0o700, parents=False, exist_ok=False)
    root_password = secrets.token_hex(32)
    app_password = secrets.token_hex(32)
    (directory / "mongo.env").write_text(
        "MONGO_INITDB_ROOT_USERNAME=staging_root\n"
        f"MONGO_INITDB_ROOT_PASSWORD={root_password}\n"
        f"INTELLIFAQ_MONGO_APP_PASSWORD={app_password}\n")
    (directory / "app.env").write_text(
        "MONGODB_URI=mongodb://intellifaq_app:" + app_password +
        "@mongo:27017/intellifaq_staging?authSource=intellifaq_staging\n")
    ca_key, ca = directory / "admin-ca.key", directory / "admin-ca.crt"
    key, csr, cert = (directory / name for name in ("admin.key", "admin.csr", "admin.crt"))
    extensions = directory / "client.ext"
    extensions.write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n")
    openssl("req", "-x509", "-newkey", "rsa:3072", "-sha256", "-nodes", "-days", "30",
            "-keyout", ca_key, "-out", ca, "-subj", "/CN=IntelliFAQ local staging admin CA",
            "-addext", "basicConstraints=critical,CA:TRUE")
    openssl("req", "-new", "-newkey", "rsa:3072", "-nodes", "-keyout", key,
            "-out", csr, "-subj", "/CN=IntelliFAQ staging operator")
    openssl("x509", "-req", "-in", csr, "-CA", ca, "-CAkey", ca_key, "-CAcreateserial",
            "-out", cert, "-days", "30", "-sha256", "-extfile", extensions)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True)
    args = parser.parse_args()
    if not args.directory.is_absolute():
        parser.error("Use an absolute path to a new private directory")
    try:
        prepare(args.directory)
    except (OSError, subprocess.SubprocessError):
        print("Preparation failed. Inspect the new private directory before retrying with a new path.", file=sys.stderr)
        raise SystemExit(1) from None
    print("Private staging files created. Initialize the administrator before starting Compose.")


if __name__ == "__main__":
    main()
