"""Prepare a locally trusted browser profile for the disposable HTML test."""
import os
from pathlib import Path
import subprocess
import tempfile


def run_browser(private, port, project, token, root):
    private = Path(private)
    def run(args, **kwargs):
        return subprocess.run(args, check=True, **kwargs)
    def openssl(*args):
        run(["openssl", *map(str, args)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    ext = private / "site.ext"
    ext.write_text("subjectAltName=DNS:independent.localhost,DNS:react.localhost\n"
                   "basicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n")
    openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", private / "site.key",
            "-out", private / "site.csr", "-subj", "/CN=independent.localhost")
    openssl("x509", "-req", "-in", private / "site.csr", "-CA", private / "admin-ca.crt",
            "-CAkey", private / "admin-ca.key", "-CAcreateserial", "-days", "1",
            "-sha256", "-extfile", ext, "-out", private / "site.crt")
    with tempfile.TemporaryDirectory(prefix="intellifaq-browser-home-") as home:
        db = Path(home) / ".pki" / "nssdb"
        db.mkdir(parents=True, mode=0o700)
        location = "sql:" + str(db)
        run(["certutil", "-N", "--empty-password", "-d", location])
        for name in ("server-ca", "admin-ca"):
            run(["certutil", "-A", "-d", location, "-n", name, "-t", "C,,",
                 "-i", str(private / (name + ".crt"))])
        env = dict(os.environ, HOME=home, STAGING_TEST_PRIVATE=str(private),
                   STAGING_TEST_PORT=str(port), STAGING_TEST_PROJECT=project,
                   STAGING_TEST_TOKEN=token)
        run(["node", "scripts/test_html_browser.cjs"], cwd=root, env=env)
