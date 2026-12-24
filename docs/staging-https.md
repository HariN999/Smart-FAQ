# Controlled HTTPS staging

This is a local, loopback-only staging installation using the packaged Linux AMD64 application, dedicated MongoDB and Caddy. It does not provision public DNS, certificates or hosting.

## Requirements

Docker with Linux AMD64 support, Compose 2.30+, Python 3 and OpenSSL 1.1.1+. Start with 4 GiB available to Docker. Use a fresh checkout and a dedicated Compose project. Never point this stack at an existing database.

## Start

Choose a new private directory outside the repository.

~~~sh
export INTELLIFAQ_STAGING_DIR="$HOME/.config/intellifaq-staging-test"
mkdir -p "$HOME/.config"
python3 scripts/prepare_staging.py --directory "$INTELLIFAQ_STAGING_DIR"
export COMPOSE_PROJECT_NAME=intellifaq-staging-test
docker compose -f compose.staging.yaml build app
~~~

Initialize the administrator interactively. The utility prompts for a hidden password of at least 12 characters and refuses to replace existing credentials.

~~~sh
docker run --rm -it --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$INTELLIFAQ_STAGING_DIR,dst=/config" \
  intellifaq:staging python setup_admin.py --env-file /config/app.env init
docker compose -f compose.staging.yaml up -d --wait mongo
docker compose -f compose.staging.yaml run --rm --no-deps app python migrate_default_project.py --indexes-only
docker compose -f compose.staging.yaml up -d --wait proxy
docker compose -f compose.staging.yaml cp \
  proxy:/data/caddy/pki/authorities/local/root.crt "$INTELLIFAQ_STAGING_DIR/server-ca.crt"
curl --cacert "$INTELLIFAQ_STAGING_DIR/server-ca.crt" \
  --resolve faq.localhost:8443:127.0.0.1 https://faq.localhost:8443/healthz
~~~

The public endpoint is https://faq.localhost:8443. Use https://admin.faq.localhost:8443 for administration. Both names must resolve to loopback. The administrator hostname requires a client certificate signed by the private staging CA and an application login. For a browser, trust the server CA in a dedicated test profile and import the client certificate. Export a password-protected PKCS#12 file if required.

~~~sh
openssl pkcs12 -export -inkey "$INTELLIFAQ_STAGING_DIR/admin.key" \
  -in "$INTELLIFAQ_STAGING_DIR/admin.crt" -certfile "$INTELLIFAQ_STAGING_DIR/admin-ca.crt" \
  -out "$INTELLIFAQ_STAGING_DIR/admin.p12"
curl --cacert "$INTELLIFAQ_STAGING_DIR/server-ca.crt" \
  --cert "$INTELLIFAQ_STAGING_DIR/admin.crt" --key "$INTELLIFAQ_STAGING_DIR/admin.key" \
  --resolve admin.faq.localhost:8443:127.0.0.1 https://admin.faq.localhost:8443/admin/projects
~~~

The last request should return 401 until authenticated. Create a project and publish a FAQ in the dashboard. Embed the generated floating or inline snippet on an independent test website using the public hostname. Staging Compose supplies the public widget origin using the published staging port. Both generated snippets use that origin. The dashboard preview and authenticated API requests continue to use the administrator address. Public widget responses allow independent origins. If the website has a Content Security Policy, allow the IntelliFAQ origin in script-src, style-src, frame-src and connect-src as appropriate. Each test client must trust the local server CA.

## Boundaries

Caddy terminates TLS, forwards only public routes on the public hostname and requires mutual TLS on the administrator hostname. Application JWT authentication and response security headers remain active. The application and MongoDB have no published ports. MongoDB has an isolated internal network and a database-scoped application account. Only the proxy binds to loopback. Containers on these networks are trusted infrastructure.

The preparation utility generates new credentials and a 30-day client certificate. Keep the CA key, client key, env files and backups private. The CA key can issue administrator certificates. Do not share it with widget users. Create a new private staging installation or arrange controlled certificate rotation before expiry. The image and port can be overridden with INTELLIFAQ_STAGING_IMAGE and INTELLIFAQ_STAGING_PORT. Build and run with the same values. Use separate project names and directories for separate installations.

## Stop and troubleshoot

~~~sh
docker compose -f compose.staging.yaml ps
docker compose -f compose.staging.yaml logs --tail=80 proxy app mongo
docker compose -f compose.staging.yaml down
~~~

Down preserves named volumes. Restart with up -d --wait proxy. If credentials in an existing MongoDB volume no longer match the env files, restore the matching private configuration. MongoDB initialization scripts run only on an empty volume. Do not delete a volume to fix authentication. If TLS fails, check hostname resolution, the copied server CA, certificate expiry and client certificate. If port 8443 is occupied, set INTELLIFAQ_STAGING_PORT and update the URLs. Check that the private directory is readable by Docker.

For rollback, stop the stack, retain the volumes and private configuration, and follow the backup and upgrade guidance in [operations](operations.md). Restore an archive only into a separate fresh database. Test compatibility with the previous application image before switching back. Never use down --volumes on an installation containing data you need.

## Verification

On Linux AMD64, run python3 scripts/test_staging_https.py. It builds the packaged application and uses a randomly named disposable Compose project, private generated credentials, a trusted local CA and verified TLS. It checks health, administrator certificate and JWT enforcement, publication, search, widget assets and cross-origin settings. It removes only its own project volumes and image afterward. Docker must be running and able to download build inputs. Local HTTPS success does not establish public DNS, public certificate renewal, real external embedding or production capacity.

## External staging approval

See [hosting options](staging-hosting-options.md) before choosing external infrastructure. No public deployment is created by this configuration.

## Target-infrastructure TLS and reverse-proxy checklist

Controlled loopback staging proves the application and Caddy route policy locally, **not** a particular public or enterprise deployment. Once a target Linux AMD64 host and domain are authorized, verify every item below before serving real traffic:

- [ ] **Public DNS & TLS:** Real domain DNS points to the reverse proxy; publicly trusted TLS certificate issued with automated renewal (e.g., ACME), TLS 1.2/1.3 only, HTTP→HTTPS redirect enabled.
- [ ] **Split host routing:** Public hostname forwards only `/healthz`, `/ask`, `/widget`, `/widget/*`, and `/projects/*/widget-settings` (returning `404` on `/admin/*`, even with spoofed `Host` or `X-Forwarded-Host` headers).
- [ ] **Admin protection:** Administrator hostname protected by mTLS or private VPN plus application JWT login; `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` preserved; `Cache-Control: no-store` on admin responses.
- [ ] **Origin & CORS configuration:** `ADMIN_TRUSTED_ORIGINS` set only to explicit trusted dashboard origins (never wildcards or visitor origins); `INTELLIFAQ_PUBLIC_WIDGET_ORIGIN` set to the canonical public HTTPS origin; public CORS exposes `Retry-After` only.
- [ ] **Forwarded headers & rate limiting:** Reverse proxy forwards client identity safely; single Uvicorn worker retained (or aggregate rate limiting enforced at the proxy before scaling workers).
- [ ] **Private networking & firewall:** Only HTTPS proxy ports exposed externally; application container (`8000`) and MongoDB (`27017`) have no published public ports and communicate over private/internal networks with database-scoped authentication.
- [ ] **Secrets & backups:** Unique production credentials stored in private mode-`600` files outside the repo/image; encrypted off-host database backup and secret-backup schedule tested via restore drill.
- [ ] **Cross-origin widget verification:** Independent HTTPS HTML and React host pages load floating (`loader.js?v=2`) and inline iframe embeds cleanly with host CSP permitting `script-src`, `style-src`, `frame-src`, and `connect-src`.
