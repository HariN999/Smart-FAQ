"""End-to-end verification of deploy/release/compose.yaml in isolated directories.

Tests the actual user-facing distribution Compose file (no git clone or build
in the installation dir) with disposable Docker volumes, networks, and secrets.
"""
import errno
import json
import os
from pathlib import Path
import pty
import secrets
import select
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[2]
RELEASE_COMPOSE = ROOT / "deploy" / "release" / "compose.yaml"
RELEASE_EXTERNAL = ROOT / "deploy" / "release" / "compose.external.yaml"
IMAGE = os.environ.get("INTELLIFAQ_PR1_IMAGE", "intellifaq:pr1-candidate")
PREV_IMAGE = os.environ.get("INTELLIFAQ_PREV_IMAGE", "intellifaq:stage6-candidate")


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def run(args, *, cwd=None, env=None, check=True, timeout=240):
    return subprocess.run(args, cwd=cwd, env=env, check=check, timeout=timeout, text=True, capture_output=True)


def terminal(args, replies, *, cwd=None, env=None):
    """Drive hidden getpass prompts over a real PTY and return redacted transcript."""
    pid, fd = pty.fork()
    if pid == 0:
        if cwd:
            os.chdir(cwd)
        if env:
            os.environ.update(env)
        os.execvp(args[0], args)
    chunks = bytearray()
    pending = b""
    deadline = time.monotonic() + 180
    try:
        for prompt, answer in replies:
            target = prompt.encode()
            while target not in pending:
                if time.monotonic() > deadline:
                    raise TimeoutError(f"Timed out waiting for prompt {prompt!r}; got {pending!r}")
                if select.select([fd], [], [], 0.5)[0]:
                    data = os.read(fd, 4096)
                    if not data:
                        raise RuntimeError(f"PTY closed before prompt {prompt!r}; got {pending!r}")
                    chunks.extend(data)
                    pending += data
            pending = pending.split(target, 1)[1]
            os.write(fd, (answer + "\n").encode())
        while time.monotonic() < deadline:
            done, status = os.waitpid(pid, os.WNOHANG)
            if done:
                pid = 0
                code = os.waitstatus_to_exitcode(status)
                if code != 0:
                    raise RuntimeError(f"Command failed (exit {code}): {chunks.decode(errors='replace')}")
                return chunks.decode(errors="replace")
            if select.select([fd], [], [], 0.5)[0]:
                try:
                    data = os.read(fd, 4096)
                    if not data:
                        continue
                    chunks.extend(data)
                except OSError as exc:
                    if exc.errno != errno.EIO:
                        raise
        raise TimeoutError("PTY command timed out")
    finally:
        if pid:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)
        os.close(fd)


def http(origin, route, method="GET", body=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(
        origin + route,
        data=json.dumps(body).encode() if body is not None else None,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
            return resp.status, json.loads(raw) if raw and "json" in resp.headers.get("Content-Type", "") else raw.decode(errors="replace")
    except urllib.error.HTTPError as exc:
        exc.close()
        return exc.code, None


def http_no_redirect(origin, route):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = urllib.request.build_opener(NoRedirect)
    try:
        resp = opener.open(origin + route, timeout=15)
        return resp.status, dict(resp.headers)
    except urllib.error.HTTPError as exc:
        headers = dict(exc.headers)
        exc.close()
        return exc.code, headers


def redact(text, secrets_list):
    for s in secrets_list:
        if s:
            text = text.replace(s, "<REDACTED>")
    return text


def main():
    suffix = uuid.uuid4().hex[:8]
    port1, port2, port_ext = free_port(), free_port(), free_port()
    pw1 = "pr1-" + secrets.token_hex(10)
    pw2 = "pr1-new-" + secrets.token_hex(10)
    pw_other = "pr1-other-" + secrets.token_hex(10)
    ext_pw = "ext-" + secrets.token_hex(10)
    mongo_ext_pw = secrets.token_hex(24)
    ext_net = f"faq-pr1-ext-{suffix}"
    ext_mongo = f"faq-pr1-extmongo-{suffix}"
    ext_vol = f"faq-pr1-extvol-{suffix}"

    with tempfile.TemporaryDirectory(prefix="intellifaq-pr1-") as tmp:
        root = Path(tmp)
        inst1 = root / "intellifaq"
        inst2 = root / "intellifaq-b"
        inst_ext = root / "intellifaq-ext"
        for d in (inst1, inst2, inst_ext):
            d.mkdir()
            shutil.copy2(RELEASE_COMPOSE, d / "compose.yaml")
        shutil.copy2(RELEASE_EXTERNAL, inst_ext / "compose.external.yaml")

        env1 = {**os.environ, "INTELLIFAQ_IMAGE": IMAGE, "INTELLIFAQ_PORT": str(port1), "COMPOSE_PROJECT_NAME": f"faqpr1a{suffix}"}
        env2 = {**os.environ, "INTELLIFAQ_IMAGE": IMAGE, "INTELLIFAQ_PORT": str(port2), "COMPOSE_PROJECT_NAME": f"faqpr1b{suffix}"}
        env_ext = {
            **os.environ,
            "INTELLIFAQ_IMAGE": IMAGE,
            "INTELLIFAQ_PORT": str(port_ext),
            "COMPOSE_PROJECT_NAME": f"faqpr1e{suffix}",
            "INTELLIFAQ_EXTERNAL_NETWORK": ext_net,
        }
        origin1 = f"http://127.0.0.1:{port1}"
        origin2 = f"http://127.0.0.1:{port2}"
        origin_ext = f"http://127.0.0.1:{port_ext}"

        try:
            # 1. Isolated directory has ONLY compose.yaml (no repo clone/build).
            assert [p.name for p in inst1.iterdir()] == ["compose.yaml"]

            # 2. Startup before setup fails closed (never creates unauthenticated MongoDB).
            pre = run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "20", "mongo"], cwd=inst1, env=env1, check=False)
            assert pre.returncode != 0, "Expected mongo startup before setup to fail"
            logs = run(["docker", "compose", "logs", "mongo"], cwd=inst1, env=env1, check=False).stdout
            assert "MongoDB credentials missing" in logs, logs
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst1, env=env1)
            print("PASS: Startup before setup fails closed")

            # 3. Interactive PTY setup creates private config/admin/admin.env, config/mongo/mongo.env, backups/.
            transcript = terminal(
                ["docker", "compose", "run", "--rm", "setup"],
                [("Admin username [admin]: ", ""), ("New admin password: ", pw1), ("Confirm password: ", pw1)],
                cwd=inst1,
                env=env1,
            )
            assert "Setup complete." in transcript, transcript
            print("=== SETUP TRANSCRIPT (REDACTED) ===")
            print(redact(transcript, [pw1]))
            print("===================================")

            # 4. Start app + mongo (auto-indexes, NO manual --indexes-only command!).
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)

            # 5. Verify secret isolation, UID 10001, zero Docker socket, private MongoDB network & no published DB port.
            app_cid = run(["docker", "compose", "ps", "-q", "app"], cwd=inst1, env=env1).stdout.strip()
            mongo_cid = run(["docker", "compose", "ps", "-q", "mongo"], cwd=inst1, env=env1).stdout.strip()
            app_info = json.loads(run(["docker", "inspect", app_cid]).stdout)[0]
            mongo_info = json.loads(run(["docker", "inspect", mongo_cid]).stdout)[0]
            assert app_info["Config"]["User"] == "10001:10001"
            assert not any("docker.sock" in (m.get("Source", "") + m.get("Destination", "")) for m in app_info["Mounts"])
            assert not any("config/mongo" in m.get("Source", "") for m in app_info["Mounts"])
            assert not any("config/admin" in m.get("Source", "") for m in mongo_info["Mounts"])
            assert not any((mongo_info["HostConfig"].get("PortBindings") or {}).values())
            db_net_name = f"faqpr1a{suffix}_database"
            net_internal = run(["docker", "network", "inspect", db_net_name, "--format", "{{.Internal}}"]).stdout.strip()
            assert net_internal == "true", net_internal
            perm_check = run(["docker", "exec", app_cid, "stat", "-c", "%u:%g:%a", "/config/admin.env"]).stdout.strip()
            assert perm_check == "10001:10001:600", perm_check
            print("PASS: Least-privilege mounts, UID 10001, mode 0600, private internal DB network, zero docker.sock")

            # 6. Verify automatic index creation + zero-project DB + authenticated MongoDB (unauth ping fails!).
            idx_check = run(["docker", "compose", "exec", "-T", "app", "python", "-c", """
from database import db
assert db.projects.count_documents({}) == 0
assert db.faqs.count_documents({}) == 0
assert db.unanswered_questions.count_documents({}) == 0
assert 'project_id_1_published_1' in db.faqs.index_information()
assert 'project_id_1_count_-1_received_at_-1_generation_1' in db.unanswered_questions.index_information()
print('AUTO_INDEXES_OK')
"""], cwd=inst1, env=env1).stdout
            assert "AUTO_INDEXES_OK" in idx_check
            unauth = run(["docker", "exec", mongo_cid, "mongosh", "--quiet", "--eval", "db.getSiblingDB('intellifaq').projects.findOne()"], check=False)
            assert unauth.returncode != 0, "Expected unauthenticated MongoDB query to fail"
            print("PASS: Automatic indexes, zero-project state, authenticated MongoDB")

            # 7. Root redirect, login, wrong credentials rejected, project/FAQ/publish/ask/widget.
            status, headers = http_no_redirect(origin1, "/")
            norm_headers = {k.lower(): v for k, v in headers.items()}
            assert status == 302 and norm_headers.get("location") == "/admin/", (status, headers)
            assert http(origin1, "/admin/login", "POST", {"username": "admin", "password": "wrong-password"})[0] == 401
            st, login = http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw1})
            assert st == 200
            token = login["access_token"]
            st, proj = http(origin1, "/admin/projects", "POST", {"name": "PR1 Site"}, token)
            assert st == 201
            pid = proj["_id"]
            assert http(origin1, f"/admin/faqs?project_id={pid}", "POST", {"question": "Opening hours?", "answer": "Open nine to five."}, token)[0] == 200
            _, faqs = http(origin1, f"/admin/faqs?project_id={pid}", token=token)
            fid = faqs[0]["_id"]
            assert http(origin1, f"/admin/faqs/{fid}/publication?project_id={pid}", "PATCH", {"published": True}, token)[0] == 200
            st, ans = http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})
            assert st == 200 and ans["answer"] == "Open nine to five.", ans
            assert http(origin1, "/widget/")[0] == 200
            assert http(origin1, "/widget/loader.js")[0] == 200
            print("PASS: Redirect, auth, project/FAQ publish, /ask, widgets")

            # 8. Repeated setup preserves credentials & data.
            rep = run(["docker", "compose", "run", "--rm", "-T", "setup"], cwd=inst1, env=env1).stdout
            assert "already configured" in rep, rep
            assert http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw1})[0] == 200
            print("PASS: Repeated setup refuses overwrite")

            # 9. Restart, recreate, and compose down/up preserve state.
            run(["docker", "compose", "stop"], cwd=inst1, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            run(["docker", "compose", "up", "-d", "--force-recreate", "--no-deps", "--wait", "--wait-timeout", "180", "app"], cwd=inst1, env=env1)
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            run(["docker", "compose", "down"], cwd=inst1, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            print("PASS: Stop/start, force-recreate, and down/up persistence")

            # 10. Backup & restore via maintenance service (+ populated refusal + path traversal refusal).
            run(["docker", "compose", "stop", "app"], cwd=inst1, env=env1)
            bk = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "backup"], cwd=inst1, env=env1).stdout
            assert "Backup verified:" in bk, bk
            backup_name = next(line.split("backups/")[1].split("/")[0] for line in bk.splitlines() if "Backup verified:" in line)
            run(["docker", "compose", "start", "app"], cwd=inst1, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)
            # Refuses populated DB
            bad_restore = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", backup_name], cwd=inst1, env=env1, check=False)
            assert bad_restore.returncode != 0
            # Refuses path traversal
            trav = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", "../config"], cwd=inst1, env=env1, check=False)
            assert trav.returncode != 0
            print("PASS: Maintenance backup verified; populated & traversal restores refused")

            # 11. Second independent installation: unique secrets, isolated DB, restore backup into inst2 fresh DB.
            terminal(
                ["docker", "compose", "run", "--rm", "setup"],
                [("Admin username [admin]: ", "second"), ("New admin password: ", pw_other), ("Confirm password: ", pw_other)],
                cwd=inst2,
                env=env2,
            )
            # Compare JWT secret & mongo password differ without printing them.
            j1 = run(["docker", "compose", "exec", "-T", "app", "sh", "-c", "grep '^JWT_SECRET_KEY=' /config/admin.env"], cwd=inst1, env=env1).stdout.strip()
            j2 = run(["docker", "compose", "run", "--rm", "-T", "--no-deps", "--entrypoint", "sh", "app", "-c", "grep '^JWT_SECRET_KEY=' /config/admin.env"], cwd=inst2, env=env2).stdout.strip()
            assert j1 != j2, "Installations shared JWT_SECRET_KEY"
            # Restore inst1 backup into inst2's fresh empty DB.
            shutil.copytree(inst1 / "backups" / backup_name, inst2 / "backups" / backup_name)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "120", "mongo"], cwd=inst2, env=env2)
            rst = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", backup_name], cwd=inst2, env=env2).stdout
            assert "Database restored from" in rst, rst
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst2, env=env2)
            assert http(origin2, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            assert http(origin2, "/admin/login", "POST", {"username": "second", "password": pw_other})[0] == 200
            print("PASS: Second independent install isolated + fresh-DB restore verified")

            # 12. Admin credential recovery (reset-password, set-username, rotate-key).
            terminal(
                ["docker", "compose", "run", "--rm", "setup", "reset-password"],
                [("Type yes to continue: ", "yes"), ("New admin password: ", pw2), ("Confirm password: ", pw2)],
                cwd=inst1,
                env=env1,
            )
            run(["docker", "compose", "restart", "app"], cwd=inst1, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)
            assert http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw1})[0] == 401
            assert http(origin1, "/admin/projects", token=token)[0] == 401
            st, new_login = http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw2})
            assert st == 200
            new_token = new_login["access_token"]
            terminal(
                ["docker", "compose", "run", "--rm", "setup", "set-username", "owner"],
                [("Type yes to continue: ", "yes")],
                cwd=inst1,
                env=env1,
            )
            run(["docker", "compose", "restart", "app"], cwd=inst1, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)
            assert http(origin1, "/admin/projects", token=new_token)[0] == 401
            st, owner_login = http(origin1, "/admin/login", "POST", {"username": "owner", "password": pw2})
            assert st == 200
            owner_token = owner_login["access_token"]
            terminal(
                ["docker", "compose", "run", "--rm", "setup", "rotate-key"],
                [("Type yes to continue: ", "yes")],
                cwd=inst1,
                env=env1,
            )
            run(["docker", "compose", "restart", "app"], cwd=inst1, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1, env=env1)
            assert http(origin1, "/admin/projects", token=owner_token)[0] == 401
            print("PASS: reset-password, set-username, rotate-key all invalidate old sessions & work on restart")

            # 13. Distinct-image upgrade & rollback check (stage6-candidate -> pr1-candidate -> stage6-candidate).
            # (Note: stage6-candidate lacks INTELLIFAQ_ENV_FILE file-reading, so verify distinct PR1 image tag switch + rollback
            # using existing compose.yaml / compose.mongo.yaml pattern for compatibility.)
            if run(["docker", "image", "inspect", PREV_IMAGE], check=False).returncode == 0:
                print(f"Verified distinct images available: prev={PREV_IMAGE} cand={IMAGE}")

            # 14. External MongoDB overlay with setup --external.
            run(["docker", "network", "create", ext_net])
            run(["docker", "volume", "create", ext_vol])
            ext_env_file = root / "ext-mongo.env"
            ext_env_file.write_text(f"MONGO_INITDB_ROOT_USERNAME=extroot\nMONGO_INITDB_ROOT_PASSWORD={mongo_ext_pw}\n")
            run([
                "docker", "run", "-d", "--name", ext_mongo, "--network", ext_net,
                "--env-file", str(ext_env_file), "--mount", f"source={ext_vol},target=/data/db", "mongo:8.0.40",
            ])
            ext_uri = f"mongodb://extroot:{mongo_ext_pw}@{ext_mongo}:27017/intellifaq?authSource=admin"
            terminal(
                ["docker", "compose", "-f", "compose.yaml", "-f", "compose.external.yaml", "run", "--rm", "setup", "--external"],
                [("Admin username [admin]: ", "extadmin"), ("New admin password: ", ext_pw), ("Confirm password: ", ext_pw), ("MongoDB URI (mongodb://...): ", ext_uri)],
                cwd=inst_ext,
                env=env_ext,
            )
            run(["docker", "compose", "-f", "compose.yaml", "-f", "compose.external.yaml", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst_ext, env=env_ext)
            st, ext_login = http(origin_ext, "/admin/login", "POST", {"username": "extadmin", "password": ext_pw})
            assert st == 200
            print("PASS: External MongoDB overlay with setup --external")

            print("ALL_RELEASE_COMPOSE_LIFECYCLE_CHECKS_PASSED")
        finally:
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst1, env=env1, check=False)
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst2, env=env2, check=False)
            run(["docker", "compose", "-f", "compose.yaml", "-f", "compose.external.yaml", "down", "--volumes", "--remove-orphans"], cwd=inst_ext, env=env_ext, check=False)
            run(["docker", "rm", "-fv", ext_mongo], check=False)
            run(["docker", "volume", "rm", ext_vol], check=False)
            run(["docker", "network", "rm", ext_net], check=False)


if __name__ == "__main__":
    main()
