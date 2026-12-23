"""Exercise terminal recovery against a disposable packaged installation."""
import errno
import json
import os
import pty
import secrets
import select
import signal
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

IMAGE = os.environ.get("INTELLIFAQ_TEST_IMAGE", "intellifaq:smoke")
PREFIX = "intellifaq-admin-test-" + uuid.uuid4().hex[:10]
NETWORK, MONGO, APP, UTILITY = [PREFIX + suffix for suffix in ("-net", "-mongo", "-app", "-cli")]


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=180).strip()


def terminal(args, replies):
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp("docker", ["docker", *args])
    data = b""
    deadline = time.monotonic() + 180
    try:
        for prompt, answer in replies:
            while prompt.encode() not in data:
                if time.monotonic() > deadline:
                    raise TimeoutError("Terminal prompt timed out")
                if select.select([fd], [], [], 1)[0]:
                    chunk = os.read(fd, 4096)
                    if not chunk:
                        raise RuntimeError("Terminal closed before prompt")
                    data += chunk
            data = data.split(prompt.encode(), 1)[1]
            os.write(fd, (answer + "\n").encode())
        while time.monotonic() < deadline:
            done, status = os.waitpid(pid, os.WNOHANG)
            if done:
                pid = 0
                if os.waitstatus_to_exitcode(status) != 0:
                    raise RuntimeError("Administrator utility failed")
                return
            if select.select([fd], [], [], 1)[0]:
                try:
                    os.read(fd, 4096)
                except OSError as exc:
                    if exc.errno != errno.EIO:
                        raise
        raise TimeoutError("Administrator utility timed out")
    finally:
        if pid:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)
        os.close(fd)


def request(base, path, body=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as exc:
        exc.close()
        return exc.code, {}


def wait(check):
    end = time.monotonic() + 180
    while time.monotonic() < end:
        try:
            if check():
                return
        except (OSError, subprocess.SubprocessError):
            pass
        time.sleep(1)
    raise TimeoutError("Service readiness timed out")


def main():
    old, new = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    try:
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "admin.env"
            mount = f"type=bind,src={directory},dst=/config"
            cli = ["run", "--rm", "-it", "--name", UTILITY, "--user", f"{os.getuid()}:{os.getgid()}",
                   "--mount", mount, IMAGE, "python", "setup_admin.py", "--env-file", "/config/admin.env"]
            prompts = [("New admin password:", old), ("Confirm password:", old)]
            terminal(cli + ["init"], prompts)
            docker("network", "create", NETWORK)
            docker("run", "-d", "--name", MONGO, "--network", NETWORK, "mongo:8.0")
            wait(lambda: docker("exec", MONGO, "mongosh", "--quiet", "--eval", "db.adminCommand({ping:1}).ok") == "1")
            docker("exec", MONGO, "mongosh", "--quiet", "--eval",
                   "const d=db.getSiblingDB('recovery'); d.projects.insertOne({_id:'p',name:'Project'}); "
                   "d.faqs.insertOne({project_id:'p',question:'Keep?',answer:'Yes',published:true});")
            def start():
                docker("run", "-d", "--name", APP, "--network", NETWORK, "-p", "127.0.0.1::8000",
                       "--env-file", str(config), "-e", "MONGODB_URI=mongodb://" + MONGO + ":27017/recovery", IMAGE)
                port = docker("port", APP, "8000/tcp").rsplit(":", 1)[1]
                base = "http://127.0.0.1:" + port
                wait(lambda: request(base, "/healthz")[0] == 200)
                return base

            base = start()
            status, session = request(base, "/admin/login", {"username": "admin", "password": old})
            if status != 200:
                raise AssertionError("Initial login failed")
            token = session["access_token"]
            docker("rm", "-f", APP)
            terminal(cli + ["reset-password"], [("Type yes to continue:", "yes"),
                     ("New admin password:", new), ("Confirm password:", new)])
            base = start()
            if request(base, "/admin/projects", token=token)[0] != 401:
                raise AssertionError("Old token accepted")
            if request(base, "/admin/login", {"username": "admin", "password": old})[0] != 401:
                raise AssertionError("Old password accepted")
            status, session = request(base, "/admin/login", {"username": "admin", "password": new})
            if status != 200 or request(base, "/admin/faqs?project_id=p", token=session["access_token"])[1][0]["answer"] != "Yes":
                raise AssertionError("Recovery or data preservation failed")
            print("Packaged administrator recovery and data preservation passed")
    finally:
        for name in (UTILITY, APP, MONGO):
            subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=30)
        subprocess.run(["docker", "network", "rm", NETWORK], capture_output=True, timeout=30)


if __name__ == "__main__":
    main()
