"""Rehearse the documented archive procedure on two disposable HTTPS installations."""
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import tempfile
import uuid

from test_staging_https import LocalHTTPS

ROOT = Path(__file__).resolve().parents[1]


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def main():
    suffix = uuid.uuid4().hex[:12]
    image = "intellifaq:recovery-" + suffix
    with tempfile.TemporaryDirectory(prefix="intellifaq-recovery-") as tmp:
        tmp = Path(tmp)
        password = secrets.token_urlsafe(32)
        stacks = []
        ports = set()

        def run(args, env=None, **kwargs):
            return subprocess.run(args, cwd=ROOT, env=env, check=True, **kwargs)

        def stack(role):
            private = tmp / role
            run(["python3", "scripts/prepare_staging.py", "--directory", str(private)])
            port = free_port()
            while port in ports:
                port = free_port()
            ports.add(port)
            name = "faq-recovery-" + role + "-" + suffix
            env = dict(os.environ, INTELLIFAQ_STAGING_DIR=str(private),
                       INTELLIFAQ_STAGING_PORT=str(port), INTELLIFAQ_STAGING_IMAGE=image)
            compose = ["docker", "compose", "-p", name, "-f", "compose.staging.yaml"]
            item = (private, port, name, env, compose)
            stacks.append(item)
            return item

        def dc(st, args, **kwargs):
            return run(st[4] + args, env=st[3], **kwargs)

        def start_proxy(st):
            dc(st, ["up", "-d", "--wait", "--wait-timeout", "240", "proxy"])
            dc(st, ["cp", "proxy:/data/caddy/pki/authorities/local/root.crt",
                    str(st[0] / "server-ca.crt")])

        def request(st, host, route, method="GET", body=None, token=None):
            private, port = st[:2]
            ctx = ssl.create_default_context(cafile=str(private / "server-ca.crt"))
            if host == "admin.faq.localhost":
                ctx.load_cert_chain(str(private / "admin.crt"), str(private / "admin.key"))
            conn = LocalHTTPS(host, port, context=ctx, timeout=60)
            headers = {"Content-Type": "application/json"}
            if token:
                headers["Authorization"] = "Bearer " + token
            try:
                conn.request(method, route, None if body is None else json.dumps(body), headers)
                response = conn.getresponse()
                data = response.read()
                if response.status not in (200, 201):
                    raise AssertionError(f"{method} {route.split('?')[0]} returned {response.status}")
                return json.loads(data)
            finally:
                conn.close()

        def admin(st, route, method="GET", body=None, token=None):
            return request(st, "admin.faq.localhost", route, method, body, token)

        def login(st):
            return admin(st, "/admin/login", "POST", {"username": "admin", "password": password})["access_token"]

        def snapshot(st):
            with (ROOT / "backend/tests/recovery_data.py").open() as script:
                return dc(st, ["run", "--rm", "-T", "--no-deps", "app", "python", "-", "snapshot"],
                          stdin=script, stdout=subprocess.PIPE).stdout

        def archive(st, action, **kwargs):
            return run(["docker", "run", "--rm", "-i", "--network", st[2] + "_database",
                        "-v", f"{ROOT / 'backend/mongo_archive.sh'}:/run/archive.sh:ro",
                        "-v", f"{st[0] / 'tools.json'}:/run/tools.json:ro", "mongo:8.0",
                        "sh", "/run/archive.sh", action, "intellifaq_staging", "/run/tools.json"],
                       env=st[3], **kwargs)

        def tools_config(st):
            values = dict(line.split("=", 1) for line in (st[0] / "mongo.env").read_text().splitlines())
            uri = "mongodb://staging_root:" + values["MONGO_INITDB_ROOT_PASSWORD"] + "@mongo:27017/?authSource=admin"
            target = st[0] / "tools.json"
            target.write_text(json.dumps({"uri": uri}))
            target.chmod(0o600)

        try:
            source = stack("source")
            run(source[4] + ["build", "app"], env=source[3])
            init_env = dict(source[3], INTELLIFAQ_TEST_PASSWORD=password)
            run(["docker", "run", "--rm", "--user", f"{os.getuid()}:{os.getgid()}",
                 "--mount", f"type=bind,src={source[0]},dst=/config", "-e", "INTELLIFAQ_TEST_PASSWORD",
                 image, "python", "-c", "import os; from pathlib import Path; from setup_admin import change; "
                 "change(Path('/config/app.env'), 'init', username='admin', password=os.environ['INTELLIFAQ_TEST_PASSWORD'])"],
                env=init_env)
            dc(source, ["up", "-d", "--wait", "--wait-timeout", "180", "mongo"])
            dc(source, ["run", "--rm", "--no-deps", "app", "python", "migrate_default_project.py", "--indexes-only"])
            start_proxy(source)
            token = login(source)
            projects = []
            for name, answer, accent in [("North", "North opens at nine.", "#225566"),
                                         ("South", "South opens at noon.", "#778899")]:
                pid = admin(source, "/admin/projects", "POST", {"name": name}, token)["_id"]
                projects.append((pid, answer))
                query = "?project_id=" + pid
                admin(source, "/admin/faqs" + query, "POST",
                      {"question": "When does the library open?", "answer": answer}, token)
                rows = admin(source, "/admin/faqs" + query, token=token)
                admin(source, "/admin/faqs/" + rows[0]["_id"] + "/publication" + query,
                      "PATCH", {"published": True}, token)
                admin(source, "/admin/faqs" + query, "POST",
                      {"question": "Holiday schedule?", "answer": "Draft only"}, token)
                admin(source, "/admin/projects/" + pid + "/widget-settings", "PUT",
                      {"title": name + " help", "accent": accent, "welcome": "Welcome " + name,
                       "suggestions": ["When does the library open?"]}, token)
                for _ in range(2):
                    request(source, "faq.localhost", "/ask", "POST",
                            {"project_id": pid, "question": "Can I borrow lunar telescopes?"})

            def verify(st):
                auth = login(st)
                listed = admin(st, "/admin/projects", token=auth)
                for (pid, answer), name in zip(projects, ("North", "South")):
                    assert any(p["_id"] == pid and p["name"] == name for p in listed)
                    rows = admin(st, "/admin/faqs?project_id=" + pid, token=auth)
                    assert len(rows) == 2 and {r["published"] for r in rows} == {True, False}
                    inbox = admin(st, "/admin/unanswered-questions?project_id=" + pid, token=auth)
                    assert any(g["question"] == "Can I borrow lunar telescopes?" and g["count"] == 2 for g in inbox)
                    settings = request(st, "faq.localhost", "/projects/" + pid + "/widget-settings")
                    assert settings["title"] == name + " help"
                    answer_data = request(st, "faq.localhost", "/ask", "POST",
                                          {"project_id": pid, "question": "When does the library open?"})
                    assert answer_data["answer"] == answer

            verify(source)  # Warm embeddings before capturing the exact baseline.
            baseline = snapshot(source)
            dc(source, ["up", "-d", "--force-recreate", "--no-deps", "--wait", "--wait-timeout", "240", "app"])
            verify(source)
            assert snapshot(source) == baseline, "Application recreation changed persisted data"
            dc(source, ["restart", "mongo"])
            dc(source, ["up", "-d", "--wait", "--wait-timeout", "240", "proxy"])
            verify(source)
            assert snapshot(source) == baseline, "Database restart changed persisted data"
            print("Application recreation and database restart preserved documents and indexes.")

            # Quiesce all application writers for the documented dump.
            dc(source, ["stop", "proxy", "app"])
            tools_config(source)
            partial = tmp / "database.partial"
            with partial.open("wb") as output:
                archive(source, "backup", stdout=output)
            import hashlib
            archive_path = tmp / "database.archive.gz"
            partial.rename(archive_path)
            digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
            (tmp / "SHA256SUMS").write_text(digest + "  database.archive.gz\n")
            assert hashlib.sha256(archive_path.read_bytes()).hexdigest() == digest
            print("Quiesced archive checksum verified:", digest)

            target = stack("target")
            # Restore only administrator settings, retaining the target's own database URI.
            keys = ("ADMIN_USERNAME=", "ADMIN_PASSWORD_HASH=", "JWT_SECRET_KEY=")
            source_admin = [line for line in (source[0] / "app.env").read_text().splitlines()
                            if line.startswith(keys)]
            assert len(source_admin) == 3
            with (target[0] / "app.env").open("a") as output:
                output.write("\n".join(source_admin) + "\n")
            dc(target, ["up", "-d", "--wait", "--wait-timeout", "180", "mongo"])
            tools_config(target)
            # A mismatched credential must fail before any restore writes.
            config = target[0] / "tools.json"
            good = config.read_text()
            config.write_text(json.dumps({"uri": "mongodb://staging_root:incorrect@mongo:27017/?authSource=admin"}))
            try:
                archive(target, "restore", input=b"", stdout=subprocess.DEVNULL)
            except subprocess.CalledProcessError:
                print("Mismatched database credentials rejected.")
            else:
                raise AssertionError("Invalid credentials accepted")
            finally:
                config.write_text(good)
            # Invalid input is rejected before restoring the valid archive.
            try:
                archive(target, "restore", input=b"invalid archive", stdout=subprocess.DEVNULL)
            except subprocess.CalledProcessError:
                print("Invalid archive rejected.")
            else:
                raise AssertionError("Invalid archive accepted")
            with archive_path.open("rb") as data:
                archive(target, "restore", stdin=data)
            assert snapshot(target) == baseline, "Restored documents or indexes differ"
            try:
                with archive_path.open("rb") as data:
                    archive(target, "restore", stdin=data)
            except subprocess.CalledProcessError:
                print("Nonempty restore destination rejected.")
            else:
                raise AssertionError("Nonempty destination accepted")
            start_proxy(target)
            verify(target)
            assert snapshot(source) == baseline, "Source changed during restoration"
            start_proxy(source)
            verify(source)
            print("Independent restore, HTTPS login, project retrieval and source preservation verified.")
        finally:
            for st in reversed(stacks):
                subprocess.run(st[4] + ["down", "--volumes", "--remove-orphans"], cwd=ROOT, env=st[3], check=False)
            subprocess.run(["docker", "image", "rm", image], check=False)


if __name__ == "__main__":
    main()
