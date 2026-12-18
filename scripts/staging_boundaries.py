"""Security checks for the disposable local HTTPS staging stack."""
import http.client
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile


def verify(request, private, port, compose, env, root, token, project):
    public, admin = "faq.localhost", "admin.faq.localhost"

    def denied(response):
        if response[0] not in (400, 401, 403, 404, 405, 421):
            raise AssertionError(f"Unexpected boundary response {response[0]}")

    # Even a valid administrator JWT must not make the public host administrative.
    paths = ["/admin/projects", "/admin/faqs", "/admin/unanswered-questions",
             f"/admin/projects/{project}/widget-settings", "/admin//projects",
             "/%61dmin/projects", "/admin%2fprojects", "/widget/../admin/projects",
             "/projects/../admin/projects", "/admin/projects/"]
    for path in paths:
        denied(request(public, path, token=token))
        denied(request(public, path, headers={"X-Forwarded-Host": admin,
                                              "Forwarded": f"host={admin};proto=https"}))
    denied(request(public, "/admin/projects", token=token,
                   headers={"Host": f"{admin}:{port}", "X-Forwarded-Host": admin}))
    denied(request(admin, "/admin/projects", client=True, token="invalid.jwt.token"))
    denied(request(admin, "/admin/unanswered-questions", client=True))

    def rejected_certificate(kind):
        try:
            result = request(admin, "/admin/projects", client=kind)
        except (ssl.SSLError, ConnectionError, http.client.RemoteDisconnected):
            return
        denied(result)
        if result[0] == 401:
            raise AssertionError("TLS accepted an untrusted or expired client certificate")

    def openssl(*args):
        subprocess.run(["openssl", *map(str, args)], check=True, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL)

    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-keyout", private / "invalid.key", "-out", private / "invalid.crt",
            "-subj", "/CN=Untrusted test")
    rejected_certificate("invalid")

    # Sign an already expired client certificate with the actual staging CA.
    with tempfile.TemporaryDirectory(dir=private) as tmp:
        tmp = Path(tmp)
        (tmp / "index").write_text("")
        (tmp / "serial").write_text("01\n")
        (tmp / "new").mkdir()
        config = tmp / "ca.cnf"
        config.write_text(
            "[ca]\ndefault_ca=issuer\n[issuer]\n"
            f"database={tmp}/index\nserial={tmp}/serial\nnew_certs_dir={tmp}/new\n"
            f"certificate={private}/admin-ca.crt\nprivate_key={private}/admin-ca.key\n"
            "default_md=sha256\ndefault_days=1\npolicy=policy\n"
            "x509_extensions=client\n[policy]\ncommonName=supplied\n"
            "[client]\nbasicConstraints=critical,CA:FALSE\n"
            "keyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n")
        openssl("ca", "-batch", "-config", config, "-in", private / "admin.csr",
                "-startdate", "20200101000000Z", "-enddate", "20200102000000Z",
                "-out", private / "expired.crt", "-notext")
    rejected_certificate("expired")

    # Verify server identity and supported TLS versions using the trusted local CA.
    def handshake(context, hostname):
        with socket.create_connection(("127.0.0.1", port), timeout=10) as sock:
            with context.wrap_socket(sock, server_hostname=hostname) as tls:
                return tls.version()

    ca = str(private / "server-ca.crt")
    for version in (ssl.TLSVersion.TLSv1_2, ssl.TLSVersion.TLSv1_3):
        ctx = ssl.create_default_context(cafile=ca)
        ctx.minimum_version = ctx.maximum_version = version
        handshake(ctx, public)
    try:
        handshake(ssl.create_default_context(cafile=ca), "wrong.localhost")
    except ssl.SSLError:
        pass
    else:
        raise AssertionError("Wrong hostname accepted")
    try:
        handshake(ssl.create_default_context(), public)
    except ssl.SSLCertVerificationError:
        pass
    else:
        raise AssertionError("Untrusted local CA accepted")

    for origin in ("https://one.example", "https://two.example"):
        widget = request(public, "/widget/", headers={"Origin": origin})
        if widget[0] != 200 or "frame-ancestors http: https:" not in widget[1].get("content-security-policy", ""):
            raise AssertionError("Widget framing failed")
        settings = request(public, f"/projects/{project}/widget-settings", headers={"Origin": origin})
        if settings[0] != 200 or settings[1].get("access-control-allow-origin") != "*":
            raise AssertionError("Public settings CORS failed")
    protected = request(admin, "/admin/projects", client=True, token=token)
    if (protected[0] != 200 or protected[1].get("x-frame-options") != "DENY"
            or "frame-ancestors 'none'" not in protected[1].get("content-security-policy", "")
            or protected[1].get("cache-control") != "no-store"):
        raise AssertionError("Administrator security headers missing")
    ids = subprocess.check_output(compose + ["ps", "-q", "app", "mongo"], cwd=root, env=env, text=True).split()
    if len(ids) != 2:
        raise AssertionError("Missing private containers")
    import json
    inspected = json.loads(subprocess.check_output(["docker", "inspect", *ids], text=True))
    for container in inspected:
        if any((container["HostConfig"].get("PortBindings") or {}).values()):
            raise AssertionError("Private service has published ports")
    print("Boundary checks passed: routing, client certificates, JWT, TLS, headers, CORS and private ports.")
