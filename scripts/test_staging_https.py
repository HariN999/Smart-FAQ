"""Exercise the packaged staging stack using an isolated, disposable Compose project."""
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import tempfile
import time
import uuid


ROOT = Path(__file__).resolve().parents[1]


class LocalHTTPS(http.client.HTTPSConnection):
    """Verify the real hostname and certificate while connecting to loopback."""
    def connect(self):
        sock = socket.create_connection(("127.0.0.1", self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise


def main():
    name = "intellifaq-stage-test-" + uuid.uuid4().hex[:12]
    image = "intellifaq:" + name
    with socket.socket() as port_socket:
        port_socket.bind(("127.0.0.1", 0))
        port = port_socket.getsockname()[1]
    password = secrets.token_urlsafe(32)
    with tempfile.TemporaryDirectory(prefix=name) as temp:
        private = Path(temp) / "private"
        subprocess.run(["python3", "scripts/prepare_staging.py", "--directory", str(private)],
                       cwd=ROOT, check=True)
        env = dict(os.environ, INTELLIFAQ_STAGING_DIR=str(private),
                   INTELLIFAQ_STAGING_PORT=str(port), INTELLIFAQ_STAGING_IMAGE=image)
        compose = ["docker", "compose", "-p", name, "-f", "compose.staging.yaml"]

        def run(args, **kwargs):
            return subprocess.run(args, cwd=ROOT, env=env, check=True, **kwargs)

        def request(host, path, method="GET", data=None, token=None, client=False, headers=None):
            context = ssl.create_default_context(cafile=str(private / "server-ca.crt"))
            if client:
                context.load_cert_chain(str(private / (client + ".crt" if isinstance(client, str) else "admin.crt")), str(private / ("admin.key" if client != "invalid" else "invalid.key")))
            conn = LocalHTTPS(host, port, context=context, timeout=30)
            hdr = dict(headers or {})
            if token:
                hdr["Authorization"] = "Bearer " + token
            body = None
            if data is not None:
                body = json.dumps(data)
                hdr["Content-Type"] = "application/json"
            try:
                conn.request(method, path, body=body, headers=hdr)
                response = conn.getresponse()
                return response.status, {key.lower(): value for key, value in response.getheaders()}, response.read()
            finally:
                conn.close()

        def expect(status, result):
            if result[0] != status:
                raise AssertionError(f"Expected HTTP {status}, received {result[0]}")
            return result

        def payload(result):
            return json.loads(result[2])

        try:
            run(compose + ["build", "app"])
            init_env = dict(env, INTELLIFAQ_TEST_PASSWORD=password)
            subprocess.run(
                ["docker", "run", "--rm", "--user", f"{os.getuid()}:{os.getgid()}",
                 "--mount", f"type=bind,src={private},dst=/config",
                 "-e", "INTELLIFAQ_TEST_PASSWORD", image, "python", "-c",
                 "import os; from pathlib import Path; from setup_admin import change; "
                 "change(Path('/config/app.env'), 'init', username='admin', "
                 "password=os.environ['INTELLIFAQ_TEST_PASSWORD'])"],
                cwd=ROOT, env=init_env, check=True)
            run(compose + ["up", "-d", "--wait", "--wait-timeout", "180", "mongo"])
            run(compose + ["run", "--rm", "--no-deps", "app", "python", "migrate_default_project.py", "--indexes-only"])
            run(compose + ["up", "-d", "--wait", "--wait-timeout", "240", "proxy"])
            run(compose + ["cp", "proxy:/data/caddy/pki/authorities/local/root.crt",
                           str(private / "server-ca.crt")])

            public, admin = "faq.localhost", "admin.faq.localhost"
            expect(200, request(public, "/healthz"))
            expect(404, request(public, "/admin/projects"))
            try:
                result = request(admin, "/admin/projects")
            except (ssl.SSLError, ConnectionError, http.client.RemoteDisconnected):
                pass
            else:
                if result[0] == 200:
                    raise AssertionError("Administrator host accepted a client without a certificate")
                if result[0] not in (400, 403, 421):
                    raise AssertionError("Unexpected response without client certificate")
            expect(401, request(admin, "/admin/projects", client=True))
            spoof = request(public, "/admin/projects", headers={"Host": f"{admin}:{port}"})
            if spoof[0] == 200:
                raise AssertionError("Public TLS connection reached administrator routes")
            login = expect(200, request(admin, "/admin/login", "POST",
                                        {"username": "admin", "password": password}, client=True))
            token = payload(login)["access_token"]
            project = payload(expect(201, request(admin, "/admin/projects", "POST",
                                                 {"name": "Disposable staging test"}, token, True)))["_id"]
            query = "?project_id=" + project
            expect(200, request(admin, "/admin/faqs" + query, "POST",
                                {"question": "What are the opening hours?",
                                 "answer": "We open at nine."}, token, True))
            faqs = payload(expect(200, request(admin, "/admin/faqs" + query, token=token, client=True)))
            expect(200, request(admin, "/admin/faqs/" + faqs[0]["_id"] + "/publication" + query,
                                "PATCH", {"published": True}, token, True))
            answer = payload(expect(200, request(public, "/ask", "POST",
                                                 {"project_id": project, "question": "What are the opening hours?"},
                                                 headers={"Origin": "https://independent.example"})))
            if answer["answer"] != "We open at nine.":
                raise AssertionError("Published FAQ was not returned")
            widget = expect(200, request(public, "/widget/", headers={"Origin": "https://independent.example"}))
            if "frame-ancestors http: https:" not in widget[1].get("content-security-policy", ""):
                raise AssertionError("Widget embedding policy missing")
            expect(200, request(public, "/widget/loader.js"))
            settings = expect(200, request(public, "/projects/" + project + "/widget-settings",
                                           headers={"Origin": "https://independent.example"}))
            if settings[1].get("access-control-allow-origin") != "*":
                raise AssertionError("Public widget CORS missing")
            protected = expect(200, request(admin, "/admin/projects", token=token, client=True))
            if protected[1].get("x-frame-options") != "DENY":
                raise AssertionError("Administrator frame protection missing")
            from staging_boundaries import verify
            verify(request, private, port, compose, env, ROOT, token, project)
            import sys
            if "--html-browser" in sys.argv[1:]:
                from html_browser_setup import run_browser
                run_browser(private, port, project, token, ROOT)
                if os.environ.get("REACT_FIXTURE_DIR"):
                    with (ROOT / "scripts" / "verify_publication_state.js").open() as checks:
                        run(compose + ["exec", "-T", "mongo", "mongosh", "--quiet"], stdin=checks)
            print("Local trusted HTTPS, mTLS, JWT, publication and widget checks passed.")
        finally:
            # Only this randomly named disposable project and its unique image are removed.
            subprocess.run(compose + ["down", "--volumes", "--remove-orphans"], cwd=ROOT, env=env, check=False)
            subprocess.run(["docker", "image", "rm", image], cwd=ROOT, env=env, check=False)


if __name__ == "__main__":
    main()
