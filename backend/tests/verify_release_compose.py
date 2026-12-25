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
ASSETS_DIR = (
    Path(os.environ["INTELLIFAQ_RELEASE_ASSETS_DIR"])
    if os.environ.get("INTELLIFAQ_RELEASE_ASSETS_DIR")
    else ROOT / "deploy" / "release"
)
RELEASE_COMPOSE = ASSETS_DIR / "compose.yaml"
RELEASE_EXTERNAL = ASSETS_DIR / "compose.external.yaml"
IMAGE = os.environ.get("INTELLIFAQ_PR1_IMAGE", "intellifaq:pr1-candidate")
MONGO_IMAGE = "mongo:8.0.40"
STRIP_ENV = (
    "COMPOSE_PROJECT_NAME",
    "COMPOSE_FILE",
    "COMPOSE_PROFILES",
    "INTELLIFAQ_ENV_FILE",
    "INTELLIFAQ_MONGO_ENV_FILE",
    "INTELLIFAQ_INSTALL_ID",
    "INTELLIFAQ_PROJECT_NAME",
)


def root_sh(work_root, script, *args):
    """Access root-owned 0700/0600 test files without weakening directory modes on Linux."""
    return run(
        ["docker", "run", "--rm", "--network", "none", "--user", "0:0", "-v", f"{work_root}:/work", MONGO_IMAGE, "sh", "-ec", script, "fs", *args]
    ).stdout


def fs_exists(work_root, path):
    rel = path.relative_to(work_root).as_posix()
    res = run(
        ["docker", "run", "--rm", "--network", "none", "--user", "0:0", "-v", f"{work_root}:/work", MONGO_IMAGE, "test", "-e", f"/work/{rel}"],
        check=False,
    )
    return res.returncode == 0


def fs_read(work_root, path):
    rel = path.relative_to(work_root).as_posix()
    return root_sh(work_root, 'cat "/work/$1"', rel)


def fs_copy(work_root, src, dst):
    src_rel = src.relative_to(work_root).as_posix()
    dst_rel = dst.relative_to(work_root).as_posix()
    root_sh(work_root, 'mkdir -p "$(dirname "/work/$2")" && cp -a "/work/$1" "/work/$2"', src_rel, dst_rel)


def fs_rm(work_root, path):
    rel = path.relative_to(work_root).as_posix()
    root_sh(work_root, 'rm -rf -- "/work/$1"', rel)


def fs_flip_first_byte(work_root, path):
    rel = path.relative_to(work_root).as_posix()
    root_sh(
        work_root,
        'f="/work/$1"; b=$(od -An -N1 -tu1 "$f" | tr -d " "); nb=$((b ^ 255)); printf "\\$(printf "%03o" "$nb")" | dd of="$f" bs=1 count=1 conv=notrunc status=none',
        rel,
    )


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def run(args, *, cwd=None, env=None, check=True, timeout=240, stdin_devnull=False):
    return subprocess.run(
        args,
        cwd=cwd,
        env=env,
        check=check,
        timeout=timeout,
        text=True,
        capture_output=True,
        stdin=subprocess.DEVNULL if stdin_devnull else None,
    )


def terminal(args, replies, *, cwd=None, env=None):
    """Drive hidden getpass prompts over a real PTY and return redacted transcript."""
    pid, fd = pty.fork()
    if pid == 0:
        if cwd:
            os.chdir(cwd)
        if env is not None:
            os.execvpe(args[0], args, env)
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
        inst_rec = root / "intellifaq-recovered"
        inst_ext = root / "intellifaq-ext"
        saved_cfg = root / "saved-inst1"
        for d in (inst1, inst2, inst_ext):
            d.mkdir()
            shutil.copy2(RELEASE_COMPOSE, d / "compose.yaml")
        shutil.copy2(RELEASE_EXTERNAL, inst_ext / "compose.external.yaml")

        base_env = {k: v for k, v in os.environ.items() if k not in STRIP_ENV}
        env1 = {**base_env, "INTELLIFAQ_IMAGE": IMAGE, "INTELLIFAQ_PORT": str(port1)}
        env2 = {**base_env, "INTELLIFAQ_IMAGE": IMAGE, "INTELLIFAQ_PORT": str(port2)}
        env_ext = {
            **base_env,
            "INTELLIFAQ_IMAGE": IMAGE,
            "INTELLIFAQ_PORT": str(port_ext),
            "INTELLIFAQ_EXTERNAL_NETWORK": ext_net,
        }
        origin1 = f"http://127.0.0.1:{port1}"
        origin2 = f"http://127.0.0.1:{port2}"
        origin_ext = f"http://127.0.0.1:{port_ext}"
        inst1_moved = root / "intellifaq-relocated"
        inst1_active = inst1
        upgrade_tag = f"intellifaq:pr1-upgrade-{suffix}"
        init_ids = []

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

            # 3. Interrupted setup before creds written (EOF at prompt) leaves config/ empty, then real setup succeeds.
            eof_res = run(["docker", "compose", "run", "--rm", "-T", "setup"], cwd=inst1, env=env1, check=False, stdin_devnull=True, timeout=60)
            assert eof_res.returncode != 0
            assert not fs_exists(root, inst1 / "config" / "admin" / "admin.env")
            assert not fs_exists(root, inst1 / "config" / "mongo" / "mongo.env")

            # Interactive PTY setup creates private config/, backups/, install-id, and .env (COMPOSE_PROJECT_NAME).
            transcript = terminal(
                ["docker", "compose", "run", "--rm", "setup"],
                [("Admin username [admin]: ", ""), ("New admin password: ", pw1), ("Confirm password: ", pw1)],
                cwd=inst1,
                env=env1,
            )
            assert "Setup complete." in transcript, transcript
            assert (inst1 / ".env").is_file()
            proj_name1 = fs_read(root, inst1 / "config" / "install-id").strip()
            assert proj_name1.startswith("intellifaq-")
            assert f"COMPOSE_PROJECT_NAME={proj_name1}" in (inst1 / ".env").read_text()
            init_ids.append(proj_name1)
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
            db_net_name = f"{proj_name1}_database"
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
            assert http(origin1, "/admin/faqs?project_id={}".format(pid), "POST", {"question": "Draft policy?", "answer": "DRAFT-ONLY"}, token)[0] == 200
            assert http(origin1, f"/admin/projects/{pid}/widget-settings", "PUT", {"title": "PR1 Help", "accent": "#1a4d52", "welcome": "Hi!", "suggestions": ["Opening hours?"]}, token)[0] == 200
            # Record one unanswered question
            http(origin1, "/ask", "POST", {"project_id": pid, "question": "Do you sell moon rocks?"})
            st, ans = http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})
            assert st == 200 and ans["answer"] == "Open nine to five.", ans
            assert http(origin1, "/widget/")[0] == 200
            assert http(origin1, "/widget/loader.js")[0] == 200
            print("PASS: Redirect, auth, project/FAQ publish, draft, widget settings, inbox, /ask, widgets")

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

            # 9b. Persistent identity across directory relocation (NO COMPOSE_PROJECT_NAME env var set!).
            run(["docker", "compose", "down"], cwd=inst1, env=env1)
            shutil.move(str(inst1), str(inst1_moved))
            inst1_active = inst1_moved
            # Losing .env while retaining config/install-id MUST fail closed (never attach an empty DB).
            saved_dotenv = (inst1_active / ".env").read_bytes()
            (inst1_active / ".env").unlink()
            lost_env = run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "25"], cwd=inst1_active, env=env1, check=False)
            assert lost_env.returncode != 0, "Expected startup without .env to fail closed"
            mongo_lost_logs = run(["docker", "compose", "logs", "mongo"], cwd=inst1_active, env=env1, check=False).stdout
            assert "Installation identity mismatch" in mongo_lost_logs, mongo_lost_logs
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst1_active, env=env1, check=False)
            # Re-running setup restores .env from config/install-id without overwriting credentials.
            restore_env = run(["docker", "compose", "run", "--rm", "-T", "setup"], cwd=inst1_active, env=env1).stdout
            assert "already configured" in restore_env, restore_env
            assert (inst1_active / ".env").read_bytes() == saved_dotenv
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1_active, env=env1)
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            assert http(origin1, f"/projects/{pid}/widget-settings")[1]["title"] == "PR1 Help"
            print("PASS: Lost-.env guard fails closed; relocation & setup restore preserve exact DB & config")

            # 10. Backup & restore via maintenance service (+ corrupted checksum, populated & path traversal refusals).
            run(["docker", "compose", "stop", "app"], cwd=inst1_active, env=env1)
            bk = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "backup"], cwd=inst1_active, env=env1).stdout
            assert "Backup verified:" in bk, bk
            backup_name = next(line.split("backups/")[1].split("/")[0] for line in bk.splitlines() if "Backup verified:" in line)
            run(["docker", "compose", "start", "app"], cwd=inst1_active, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1_active, env=env1)
            # Refuses populated DB
            bad_restore = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", backup_name], cwd=inst1_active, env=env1, check=False)
            assert bad_restore.returncode != 0
            # Refuses path traversal & missing dir
            trav = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", "../config"], cwd=inst1_active, env=env1, check=False)
            assert trav.returncode != 0
            missing = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", "does-not-exist"], cwd=inst1_active, env=env1, check=False)
            assert missing.returncode != 0
            # Save matching private config + .env for full disaster-recovery check in step 13b.
            fs_copy(root, inst1_active / "config", saved_cfg / "config")
            fs_copy(root, inst1_active / ".env", saved_cfg / ".env")
            # Rejects corrupted archive checksum
            corrupt_dir = inst1_active / "backups" / "corrupt-test"
            fs_copy(root, inst1_active / "backups" / backup_name, corrupt_dir)
            fs_flip_first_byte(root, corrupt_dir / "database.archive.gz")
            corrupt_res = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", "corrupt-test"], cwd=inst1_active, env=env1, check=False)
            assert corrupt_res.returncode != 0 and "checksum" in corrupt_res.stderr.lower(), corrupt_res.stderr
            fs_rm(root, corrupt_dir)
            print("PASS: Maintenance backup verified; populated, missing, traversal & corrupt checksum restores refused")

            # 11. Second independent installation (unique ID & secrets) + full recovery of DB + config.
            terminal(
                ["docker", "compose", "run", "--rm", "setup"],
                [("Admin username [admin]: ", "second"), ("New admin password: ", pw_other), ("Confirm password: ", pw_other)],
                cwd=inst2,
                env=env2,
            )
            proj_name2 = fs_read(root, inst2 / "config" / "install-id").strip()
            assert proj_name2 != proj_name1, "Installations shared install-id"
            init_ids.append(proj_name2)
            j1 = run(["docker", "compose", "exec", "-T", "app", "sh", "-c", "grep '^JWT_SECRET_KEY=' /config/admin.env"], cwd=inst1_active, env=env1).stdout.strip()
            j2 = run(["docker", "compose", "run", "--rm", "-T", "--no-deps", "--entrypoint", "sh", "app", "-c", "grep '^JWT_SECRET_KEY=' /config/admin.env"], cwd=inst2, env=env2).stdout.strip()
            assert j1 != j2, "Installations shared JWT_SECRET_KEY"
            # Backup failure on empty DB prints actionable restart message
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "120", "mongo"], cwd=inst2, env=env2)
            empty_bk = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "backup"], cwd=inst2, env=env2, check=False)
            assert empty_bk.returncode != 0 and "docker compose start app" in empty_bk.stderr, empty_bk.stderr
            # Restore inst1 backup into inst2's fresh empty DB and verify project ID, draft, widget settings & inbox.
            fs_copy(root, inst1_active / "backups" / backup_name, inst2 / "backups" / backup_name)
            rst = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", backup_name], cwd=inst2, env=env2).stdout
            assert "Database restored from" in rst, rst
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst2, env=env2)
            assert http(origin2, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            assert http(origin2, "/ask", "POST", {"project_id": pid, "question": "Draft policy?"})[1]["answer"] != "DRAFT-ONLY"
            assert http(origin2, f"/projects/{pid}/widget-settings")[1]["title"] == "PR1 Help"
            st2, login2 = http(origin2, "/admin/login", "POST", {"username": "second", "password": pw_other})
            assert st2 == 200
            _, inbox2 = http(origin2, f"/admin/unanswered-questions?project_id={pid}", token=login2["access_token"])
            assert any(g["question"] == "Do you sell moon rocks?" for g in inbox2), inbox2
            print("PASS: Second install isolated, empty backup fails cleanly, full restore verified (draft/widget/inbox)")

            # 12. Admin credential recovery (reset-password, set-username, rotate-key).
            terminal(
                ["docker", "compose", "run", "--rm", "setup", "reset-password"],
                [("Type yes to continue: ", "yes"), ("New admin password: ", pw2), ("Confirm password: ", pw2)],
                cwd=inst1_active,
                env=env1,
            )
            run(["docker", "compose", "restart", "app"], cwd=inst1_active, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1_active, env=env1)
            assert http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw1})[0] == 401
            assert http(origin1, "/admin/projects", token=token)[0] == 401
            st, new_login = http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw2})
            assert st == 200
            new_token = new_login["access_token"]
            terminal(
                ["docker", "compose", "run", "--rm", "setup", "set-username", "owner"],
                [("Type yes to continue: ", "yes")],
                cwd=inst1_active,
                env=env1,
            )
            run(["docker", "compose", "restart", "app"], cwd=inst1_active, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1_active, env=env1)
            assert http(origin1, "/admin/projects", token=new_token)[0] == 401
            st, owner_login = http(origin1, "/admin/login", "POST", {"username": "owner", "password": pw2})
            assert st == 200
            owner_token = owner_login["access_token"]
            terminal(
                ["docker", "compose", "run", "--rm", "setup", "rotate-key"],
                [("Type yes to continue: ", "yes")],
                cwd=inst1_active,
                env=env1,
            )
            run(["docker", "compose", "restart", "app"], cwd=inst1_active, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst1_active, env=env1)
            assert http(origin1, "/admin/projects", token=owner_token)[0] == 401
            print("PASS: reset-password, set-username, rotate-key all invalidate old sessions & work on restart")

            # 13. Real distinct-image upgrade & rollback without repeating setup.
            subprocess.run(
                ["docker", "build", "--platform", "linux/amd64", "-t", upgrade_tag, "-"],
                input=f'FROM {IMAGE}\nLABEL org.opencontainers.image.revision="pr1-upgrade-test"\n',
                text=True, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            id_before = run(["docker", "image", "inspect", IMAGE, "--format", "{{.Id}}"]).stdout.strip()
            id_after = run(["docker", "image", "inspect", upgrade_tag, "--format", "{{.Id}}"]).stdout.strip()
            assert id_before != id_after
            env1_up = {**env1, "INTELLIFAQ_IMAGE": upgrade_tag}
            run(["docker", "compose", "up", "-d", "--no-deps", "--wait", "--wait-timeout", "180", "app"], cwd=inst1_active, env=env1_up)
            running_up = run(["docker", "inspect", run(["docker", "compose", "ps", "-q", "app"], cwd=inst1_active, env=env1_up).stdout.strip(), "--format", "{{.Image}}"]).stdout.strip()
            assert running_up == id_after, (running_up, id_after)
            assert http(origin1, "/admin/login", "POST", {"username": "owner", "password": pw2})[0] == 200
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            assert http(origin1, f"/projects/{pid}/widget-settings")[1]["title"] == "PR1 Help"
            # Roll back to previous image ID without repeating setup.
            run(["docker", "compose", "up", "-d", "--no-deps", "--wait", "--wait-timeout", "180", "app"], cwd=inst1_active, env=env1)
            running_rb = run(["docker", "inspect", run(["docker", "compose", "ps", "-q", "app"], cwd=inst1_active, env=env1).stdout.strip(), "--format", "{{.Image}}"]).stdout.strip()
            assert running_rb == id_before, (running_rb, id_before)
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            print("PASS: Distinct-image upgrade & rollback verified without repeating setup")

            # 13b. Full disaster recovery using matching private config + .env + DB backup into a fresh dir/volume.
            inst_rec.mkdir()
            shutil.copy2(RELEASE_COMPOSE, inst_rec / "compose.yaml")
            fs_copy(root, saved_cfg / "config", inst_rec / "config")
            fs_copy(root, saved_cfg / ".env", inst_rec / ".env")
            fs_copy(root, inst1_active / "backups" / backup_name, inst_rec / "backups" / backup_name)
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst1_active, env=env1)
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "120", "mongo"], cwd=inst_rec, env=env1)
            rec_rst = run(["docker", "compose", "run", "--rm", "-T", "maintenance", "restore", backup_name], cwd=inst_rec, env=env1).stdout
            assert "Database restored from" in rec_rst, rec_rst
            run(["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "180"], cwd=inst_rec, env=env1)
            rec_app_cid = run(["docker", "compose", "ps", "-q", "app"], cwd=inst_rec, env=env1).stdout.strip()
            assert run(["docker", "exec", rec_app_cid, "stat", "-c", "%u:%g:%a", "/config/admin.env"]).stdout.strip() == "10001:10001:600"
            st_rec, rec_login = http(origin1, "/admin/login", "POST", {"username": "admin", "password": pw1})
            assert st_rec == 200, st_rec
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "When do you open?"})[1]["answer"] == "Open nine to five."
            assert http(origin1, "/ask", "POST", {"project_id": pid, "question": "Draft policy?"})[1]["answer"] != "DRAFT-ONLY"
            assert http(origin1, f"/projects/{pid}/widget-settings")[1]["title"] == "PR1 Help"
            _, rec_inbox = http(origin1, f"/admin/unanswered-questions?project_id={pid}", token=rec_login["access_token"])
            assert any(g["question"] == "Do you sell moon rocks?" for g in rec_inbox), rec_inbox
            print("PASS: Complete recovery with matching private config + .env + DB backup (original login & data)")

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
            if inst_rec.exists():
                run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst_rec, env=env1, check=False)
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst1_active, env=env1, check=False)
            if inst1.exists():
                run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst1, env=env1, check=False)
            run(["docker", "compose", "down", "--volumes", "--remove-orphans"], cwd=inst2, env=env2, check=False)
            run(["docker", "compose", "-f", "compose.yaml", "-f", "compose.external.yaml", "down", "--volumes", "--remove-orphans"], cwd=inst_ext, env=env_ext, check=False)
            for pid_name in init_ids:
                run(["docker", "volume", "rm", f"{pid_name}_mongo-data"], check=False)
            run(["docker", "image", "rm", "-f", upgrade_tag], check=False)
            run(["docker", "rm", "-fv", ext_mongo], check=False)
            run(["docker", "volume", "rm", ext_vol], check=False)
            run(["docker", "network", "rm", ext_net], check=False)
            # Remove root-owned files before TemporaryDirectory exits on Linux.
            run(["docker", "run", "--rm", "--network", "none", "--user", "0:0", "-v", f"{root}:/work", MONGO_IMAGE, "sh", "-ec", "find /work -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +"], check=False)


if __name__ == "__main__":
    main()
