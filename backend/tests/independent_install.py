"""Rehearse the operator guide against an extracted, verified preview package.

The checkout supplies only test drivers. All installation and recovery inputs
are from the distribution directory; no application build is allowed.
"""
from contextlib import ExitStack
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import json
import os
from pathlib import Path
import pty
import secrets
import select
import stat
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

TESTS = Path(__file__).resolve().parent
PACKAGE = Path.cwd()
IMAGE = os.environ["INTELLIFAQ_IMAGE"]
MODE = os.environ["DATABASE_MODE"]
SUFFIX = uuid.uuid4().hex[:12]
PORT = int(os.environ["INTELLIFAQ_PORT"])
ORIGIN = f"http://127.0.0.1:{PORT}"


def run(args, **kwargs):
    return subprocess.run(args, check=True, timeout=240, **kwargs)


def output(args, **kwargs):
    return run(args, stdout=subprocess.PIPE, **kwargs).stdout


def terminal(args, replies):
    """Drive the documented hidden password prompts through a real PTY."""
    master, slave = pty.openpty()
    process = subprocess.Popen(args, stdin=slave, stdout=slave, stderr=slave)
    os.close(slave)
    deadline = time.monotonic() + 60
    pending = b""
    try:
        for prompt, reply in replies:
            while prompt not in pending:
                if time.monotonic() >= deadline or process.poll() is not None:
                    raise RuntimeError("Credential utility did not reach the expected prompt")
                if select.select([master], [], [], 0.2)[0]:
                    pending += os.read(master, 4096)
            pending = pending.split(prompt, 1)[1]
            os.write(master, reply.encode() + b"\n")
        while process.poll() is None:
            if time.monotonic() >= deadline:
                raise TimeoutError("Credential utility did not finish")
            if select.select([master], [], [], 0.2)[0]:
                try:
                    os.read(master, 4096)
                except OSError:
                    break
        if process.wait(timeout=10):
            raise RuntimeError("Credential utility failed")
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
        os.close(master)


class Installation:
    def __init__(self, private, role, mode):
        self.private = private
        private.mkdir(mode=0o700)
        self.name = "faq-independent-" + role + "-" + SUFFIX
        self.mode = mode
        self.network = self.name + ("_default" if mode == "bundled" else "-db")
        self.host = "mongo" if mode == "bundled" else self.name + "-mongo"
        self.volume = self.name + ("_mongo-data" if mode == "bundled" else "-data")
        self.app_env = private / "admin.env"
        self.mongo_env = private / "mongo.env"
        self.password = secrets.token_hex(24)
        self.mongo_password = secrets.token_hex(32)
        self.env = dict(os.environ, COMPOSE_PROJECT_NAME=self.name,
                        INTELLIFAQ_ENV_FILE=str(self.app_env), INTELLIFAQ_MONGO_ENV_FILE=str(self.mongo_env),
                        INTELLIFAQ_EXTERNAL_NETWORK=self.network)
        self.compose = ["docker", "compose", "-f", "compose.yaml", "-f",
                        "compose.mongo.yaml" if mode == "bundled" else "compose.external.yaml"]

    def dc(self, args, **kwargs):
        return run(self.compose + args, env=self.env, **kwargs)

    def credential(self, action, password):
        args = ["docker", "run", "--rm", "-it", "--platform", "linux/amd64",
                "--user", f"{os.getuid()}:{os.getgid()}", "--mount",
                f"type=bind,src={self.private},dst=/config", IMAGE,
                "python", "setup_admin.py", "--env-file", "/config/admin.env", action]
        replies = [] if action == "init" else [(b"Type yes to continue: ", "yes")]
        terminal(args, replies + [(b"New admin password: ", password), (b"Confirm password: ", password)])
        assert stat.S_IMODE(self.app_env.stat().st_mode) == 0o600

    def configure(self):
        self.credential("init", self.password)
        self.mongo_env.write_text("MONGO_INITDB_ROOT_USERNAME=intellifaq\nMONGO_INITDB_ROOT_PASSWORD="
                                  + self.mongo_password + "\n")
        uri = f"mongodb://intellifaq:{self.mongo_password}@{self.host}:27017/"
        with self.app_env.open("a") as f:
            f.write("MONGODB_URI=" + uri + "intellifaq?authSource=admin\n")
        self.tools = self.private / "tools.json"
        self.tools.write_text(json.dumps({"uri": uri + "?authSource=admin"}))
        assert stat.S_IMODE(self.mongo_env.stat().st_mode) == 0o600
        assert stat.S_IMODE(self.tools.stat().st_mode) == 0o600

    def database_start(self):
        if self.mode == "bundled":
            self.dc(["up", "-d", "--wait", "mongo"])
        else:
            run(["docker", "network", "create", self.network])
            run(["docker", "volume", "create", self.volume])
            run(["docker", "run", "-d", "--name", self.host, "--network", self.network,
                 "--env-file", str(self.mongo_env), "--mount", f"source={self.volume},target=/data/db", "mongo:8.0"])
            self.dc(["run", "--rm", "-T", "--no-deps", "--pull", "never", "app", "python", "-c",
                     "from database import client; client.admin.command('ping')"])
        print(f"{self.mode}: authenticated database reachable", flush=True)

    def migrate(self):
        self.dc(["run", "--rm", "-T", "--pull", "never", "app", "python", "migrate_default_project.py", "--indexes-only"])
        self.dc(["run", "--rm", "-T", "--no-deps", "--pull", "never", "app", "python", "-c",
                 "from database import db; "
                 "assert db.projects.count_documents({}) == 0; "
                 "assert db.faqs.count_documents({}) == 0; "
                 "assert db.unanswered_questions.count_documents({}) == 0; "
                 "assert 'project_id_1_published_1' in db.faqs.index_information(); "
                 "assert 'project_id_1_count_-1_received_at_-1_generation_1' in db.unanswered_questions.index_information()"])
        print(f"{self.mode}: verified zero-project database with required indexes", flush=True)

    def start(self):
        self.dc(["up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "180"])
        assert api("/healthz")[0] == 200

    def snapshot(self):
        with (TESTS / "recovery_data.py").open() as script:
            return output(self.compose + ["run", "--rm", "-T", "--no-deps", "--pull", "never",
                                          "app", "python", "-", "snapshot"], env=self.env, stdin=script)

    def archive(self, action, **kwargs):
        return run(["docker", "run", "--rm", "-i", "--network", self.network,
                    "-v", f"{PACKAGE / 'backend/mongo_archive.sh'}:/run/archive.sh:ro",
                    "-v", f"{self.tools}:/run/tools.json:ro", "mongo:8.0", "sh",
                    "/run/archive.sh", action, "intellifaq", "/run/tools.json"], **kwargs)

    def cleanup(self):
        subprocess.run(self.compose + ["down", "--volumes", "--remove-orphans"], env=self.env,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90)
        if self.mode == "external":
            subprocess.run(["docker", "rm", "-f", self.host], capture_output=True, timeout=30)
            subprocess.run(["docker", "volume", "rm", self.volume], capture_output=True, timeout=30)
            subprocess.run(["docker", "network", "rm", self.network], capture_output=True, timeout=30)


def api(route, method="GET", data=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(ORIGIN + route, method=method, headers=headers,
                                 data=json.dumps(data).encode() if data is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, json.load(res)
    except urllib.error.HTTPError as exc:
        return exc.code, None


def login(password, status=200):
    code, result = api("/admin/login", "POST", {"username": "admin", "password": password})
    assert code == status
    return result["access_token"] if status == 200 else None


def verify(installation, fixture):
    token = login(installation.password)
    pid = fixture["id"]
    status, projects = api("/admin/projects", token=token)
    assert status == 200 and any(p["_id"] == pid and p["name"] == "Independent library" for p in projects)
    status, rows = api("/admin/faqs?project_id=" + pid, token=token)
    assert status == 200 and any(r["question"] == fixture["question"] and r["published"]
                                 and r["answer"] == fixture["answer"] for r in rows)
    status, groups = api("/admin/unanswered-questions?project_id=" + pid, token=token)
    assert status == 200 and [g["question"] for g in groups] == ["Are lunar telescopes available?"]
    status, settings = api("/projects/" + pid + "/widget-settings")
    assert status == 200 and settings["title"] == fixture["title"]
    status, result = api("/ask", "POST", {"project_id": pid, "question": fixture["question"]})
    assert status == 200 and result["answer"] == fixture["answer"]
    return token


def dynamic_restart(private, password, stop, start):
    """Keep both host origins serving their original files throughout the outage."""
    hosts = []
    with ExitStack() as resources:
        for i in range(2):
            directory = private / str(i)
            directory.mkdir()
            handler = partial(SimpleHTTPRequestHandler, directory=str(directory))
            server = resources.enter_context(ThreadingHTTPServer(("127.0.0.1", 0), handler))
            Thread(target=server.serve_forever, daemon=True).start()
            resources.callback(server.shutdown)
            hosts.append(f"http://127.0.0.1:{server.server_port}")
        env = dict(os.environ, TEST_SERVICE_ORIGIN=ORIGIN, TEST_HOST_DIRECTORY=str(private),
                   TEST_HOST_ORIGINS=json.dumps(hosts), TEST_ADMIN_PASSWORD=password)

        def exercise(phase):
            run(["node", str(TESTS / "live_dynamic.cjs"), phase], env=env)

        exercise("setup")
        stop()
        exercise("offline")
        start()
        exercise("recovered")


def main():
    assert not (PACKAGE / ".git").exists() and not (PACKAGE / "Dockerfile").exists()
    assert (PACKAGE / "docs/operations.md").is_file()
    assert MODE in ("bundled", "external")
    os.umask(0o077)
    run(["docker", "pull", "mongo:8.0"])
    with tempfile.TemporaryDirectory(prefix="intellifaq-independent-") as temp:
        private = Path(temp)
        source = Installation(private / "source", "source", MODE)
        target = Installation(private / "target", "target", "external")
        try:
            source.configure()
            source.database_start()
            source.migrate()
            source.start()
            fixture_path = private / "fixture.json"
            run(["node", str(TESTS / "independent_install.cjs")],
                env=dict(os.environ, TEST_ADMIN_PASSWORD=source.password, TEST_FIXTURE=str(fixture_path)))
            fixture = json.loads(fixture_path.read_text())
            if MODE == "bundled":
                dynamic_restart(private, source.password, lambda: source.dc(["stop"]), source.start)
            else:
                source.dc(["stop"])
                source.start()
            verify(source, fixture)
            print("Restart preserved project, published FAQ, settings and inbox.", flush=True)

            source.dc(["stop", "app"])
            baseline = source.snapshot()
            archive_dir = private / "backup"
            archive_dir.mkdir()
            partial = archive_dir / "database.partial"
            archive = archive_dir / "database.archive.gz"
            with partial.open("wb") as f:
                source.archive("backup", stdout=f)
            partial.rename(archive)
            (archive_dir / "SHA256SUMS").write_bytes(output(["sha256sum", archive.name], cwd=archive_dir))
            run(["sha256sum", "-c", "SHA256SUMS"], cwd=archive_dir)

            target.configure()
            target.database_start()
            with archive.open("rb") as f:
                target.archive("restore", stdin=f)
            assert target.snapshot() == baseline
            with archive.open("rb") as f:
                refused = subprocess.run(["docker", "run", "--rm", "-i", "--network", target.network,
                    "-v", f"{PACKAGE / 'backend/mongo_archive.sh'}:/run/archive.sh:ro",
                    "-v", f"{target.tools}:/run/tools.json:ro", "mongo:8.0", "sh",
                    "/run/archive.sh", "restore", "intellifaq", "/run/tools.json"], stdin=f,
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120)
            assert refused.returncode and b"Restore requires an empty database" in refused.stderr
            assert target.snapshot() == baseline and source.snapshot() == baseline
            target.start()
            verify(target, fixture)
            print("Independent restore verified exact documents and indexes, protected source, and rejected nonempty destination.", flush=True)
            target.dc(["stop", "app"])
            source.start()
            old_token = verify(source, fixture)
            previous_config = source.app_env.read_text()
            new_password = secrets.token_hex(24)
            source.credential("reset-password", new_password)
            assert next(l for l in previous_config.splitlines() if l.startswith("MONGODB_URI=")) in source.app_env.read_text().splitlines()
            source.dc(["up", "-d", "--no-build", "--pull", "never", "--no-deps", "--force-recreate", "--wait", "app"])
            login(source.password, 401)
            assert api("/admin/projects", token=old_token)[0] == 401
            source.password = new_password
            verify(source, fixture)
            print("Password reset via secure prompt invalidated old password and JWT; database retained.", flush=True)

            source.dc(["down"])
            run(["docker", "volume", "inspect", source.volume], stdout=subprocess.DEVNULL)
            if MODE == "external":
                assert output(["docker", "inspect", "--format", "{{.State.Running}}", source.host]).strip() == b"true"
            source.start()
            verify(source, fixture)
            print("Safe uninstall retained storage; reinstall with the same package recovered data.", flush=True)
            print(f"INDEPENDENT_INSTALL_PASS mode={MODE} image={IMAGE}", flush=True)
        finally:
            target.cleanup()
            source.cleanup()


if __name__ == "__main__":
    main()
