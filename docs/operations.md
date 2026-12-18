# Smart-FAQ operator guide

## Choose a version

The preview distribution is a Linux AMD64 OCI archive produced by the
[Versioned distribution workflow](../.github/workflows/distribution.yml). Each build
has a `smartfaq:0.6.0-preview.<revision>` tag. The artifact contains the OCI
archive, its manifest, the manifest digest, the image configuration digest and
SHA-256 checksums. The manifest digest identifies the image content. The tag
selects a local name. Preview artifacts are retained for seven days in GitHub
Actions and require access to the workflow run. They have no public registry
location. Record the run URL and retain a verified copy in your own artifact
storage for long-term use.

Install Docker, Docker Compose 2.30 or later, Git, the GitHub CLI and Skopeo.
On an AMD64 Linux host, download the `smartfaq-linux-amd64` artifact from a
successful Versioned distribution run for the desired revision. Replace
`RUN_ID` with that run's ID. Authenticate the GitHub CLI if required.

```sh
gh run download RUN_ID --repo HariN999/Smart-FAQ --name smartfaq-linux-amd64 --dir distribution
cd distribution
sha256sum -c SHA256SUMS
skopeo inspect --raw oci-archive:smartfaq.oci.tar > checked-manifest.json
cmp manifest.json checked-manifest.json
. ./image.env
test "sha256:$(sha256sum manifest.json | cut -d' ' -f1)" = "$IMAGE_DIGEST"
skopeo copy --format v2s2 oci-archive:smartfaq.oci.tar "docker-daemon:$SMARTFAQ_IMAGE"
skopeo inspect --config oci-archive:smartfaq.oci.tar > oci-config.json
docker image inspect "$SMARTFAQ_IMAGE" > docker-config.json
python3 - <<'PYVERIFY'
import json
with open("oci-config.json") as source, open("docker-config.json") as loaded:
    expected = json.load(source)
    actual, = json.load(loaded)
assert expected["rootfs"]["diff_ids"] == actual["RootFS"]["Layers"]
assert expected["config"]["Labels"] == actual["Config"]["Labels"]
PYVERIFY
export SMARTFAQ_IMAGE
cd ..
```

Keep the revision-matched repository checkout for the Compose files and
recovery helper. On macOS use `shasum -a 256` in place of `sha256sum`.
ARM hosts require AMD64 emulation and have not been verified natively.
For a preview install, use `--no-build --pull never` with Compose startup
so the loaded image is used. Pass `--pull never` to Compose run commands
for the application. Preserve `SMARTFAQ_IMAGE` in the operator environment
for subsequent commands. MongoDB images are obtained separately.

## Verified preview

The [Linux distribution run](https://github.com/HariN999/Smart-FAQ/actions/runs/49815820269)
built and downloaded the same OCI artifact on independent bundled and external
MongoDB runners. The tested tag was `smartfaq:0.6.0-preview.e2a5d6061aad`,
with manifest digest
`sha256:34aee4a0709cea1617de60e70766b156db819c65fdba9848abdc3e7bc9b0cb11`.
The architecture was `linux/amd64`. Browser checks covered sign-in, FAQ
publication, visitor search, floating and inline widgets. Both installations
retained the answer after application recreation. The workflow also checks
the image layers and labels after loading, and checks that runtime env files
are absent from the image. This preview artifact expires according to the
workflow retention policy. Registry publication and a stable release remain
separate maintainer decisions.

## Configure the installation

## Build from source

From a clean checkout, build the Linux AMD64 CPU image. On an ARM host, these commands require AMD64 emulation. The build downloads the pinned embedding model. The running image uses its packaged model offline.

```bash
docker build --platform linux/amd64 -t smartfaq:local .
```

Create a private configuration directory outside the checkout. Run setup once and choose the admin password at the hidden prompt. This writes the username, password hash and signing key to a file readable by its owner.

```bash
config_dir="$HOME/.config/smartfaq"
mkdir -p "$config_dir"
docker run --rm -it --platform linux/amd64 --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$config_dir,dst=/config" "${SMARTFAQ_IMAGE:-smartfaq:local}" \
  python setup_admin.py --env-file /config/admin.env
```

Set `MONGODB_URI` in your shell to the operator-supplied URI, including the database name. MongoDB must be reachable from inside the container. For example, a MongoDB instance on your Docker Desktop host can use `mongodb://host.docker.internal:27017/smartfaq`. For an authenticated remote database, supply the connection string through your deployment’s secret configuration.

Initialize the default project and indexes, then run the application with the same database. The initialization command also assigns existing unscoped FAQs to the default project. Back up an existing installation before that migration.

```bash
docker run --rm --platform linux/amd64 -e MONGODB_URI "${SMARTFAQ_IMAGE:-smartfaq:local}" python migrate_default_project.py
docker run --rm --name smartfaq --platform linux/amd64 -p 127.0.0.1:8080:8000 \
  -e MONGODB_URI --env-file "$config_dir/admin.env" "${SMARTFAQ_IMAGE:-smartfaq:local}"
```

Open [visitor search](http://localhost:8080/) or [administration](http://localhost:8080/admin/). Publish a FAQ in the default project to try visitor search. Each website’s integration snippets use its selected project and the origin where you open the dashboard. Open the dashboard through the externally reachable HTTPS origin when copying snippets for other sites.

The Docker CI job builds from a clean checkout, starts a disposable external MongoDB, initializes the database and passes fresh credentials at runtime. Chrome signs in, creates and publishes a FAQ, retrieves the answer on the visitor page, then runs both generated embeds on another origin. See the [image workflow](../.github/workflows/docker-image.yml) and [browser smoke test](../backend/tests/docker_image.cjs).

## Install with Docker Compose

Use Docker Compose 2.30 or later. For a preview installation, skip the source build and use the exported `SMARTFAQ_IMAGE` in the password setup command. For a source installation, run the image build and password setup above first. Then point Compose to that private configuration. Use absolute paths and keep the configuration directory outside your checkout. The application listens on loopback at port 8080 by default. Set `SMARTFAQ_PORT` before startup to use a different port.

```bash
export SMARTFAQ_ENV_FILE="$HOME/.config/smartfaq/admin.env"
```

### Bundled MongoDB

Create a private MongoDB configuration file and append its connection URI to the new application file once. The generated password is hexadecimal, so it can be used in the URI as written.

```bash
export SMARTFAQ_MONGO_ENV_FILE="$HOME/.config/smartfaq/mongo.env"
(
  umask 077
  mongo_password="$(openssl rand -hex 32)"
  printf 'MONGO_INITDB_ROOT_USERNAME=smartfaq
MONGO_INITDB_ROOT_PASSWORD=%s
' \
    "$mongo_password" > "$SMARTFAQ_MONGO_ENV_FILE"
  printf 'MONGODB_URI=mongodb://smartfaq:%s@mongo:27017/smartfaq?authSource=admin
' \
    "$mongo_password" >> "$SMARTFAQ_ENV_FILE"
)
docker compose -f compose.yaml -f compose.mongo.yaml run --rm --pull never app python migrate_default_project.py
docker compose -f compose.yaml -f compose.mongo.yaml up -d --no-build --pull never --wait
```

Compose waits for the bundled database before starting the application. MongoDB uses the named `mongo-data` volume and has no published host port. Use the same two Compose files and project name on subsequent runs. Ordinary `down` retains the database volume. `down -v` deletes it. The credentials in `mongo.env` initialize a fresh volume. Changing the file later requires a corresponding MongoDB password rotation.

### External MongoDB

Add a single `MONGODB_URI` entry to the private application file using the operator-provided address and database name. Use an address reachable from the container. Store values as plain `KEY=value` lines without shell quotes. Compose reads the file as-is, including the dollar signs in the admin password hash.

```bash
docker compose run --rm --pull never app python migrate_default_project.py
docker compose up -d --no-build --pull never --wait
```

Initialize a clean database before serving traffic. For a database with existing data, take a backup before running initialization because the migration assigns legacy unscoped FAQs to the default project. Repeating the migration preserves existing projects and scoped FAQs. After startup, open [visitor search](http://localhost:8080/) or [administration](http://localhost:8080/admin/). Compose checks application readiness at `/healthz`, which returns HTTP 503 if MongoDB is unavailable.


## Back up and restore the application database

Use a maintenance window. Stop every Smart-FAQ app instance and any other writers to the selected database before the dump. Public questions can write inbox entries and cached embeddings. Keep MongoDB running. Use compatible MongoDB server and Database Tools versions for recovery. The following procedure uses the tools in the same MongoDB 8.0 image as the bundled installation.

1. Prepare a private directory outside the checkout, for example `$HOME/.smartfaq/backups`, with mode 700. Set `umask 077`. Create a mode-600 `source.json` there containing one field, for example `{"uri":"mongodb://USER:ENCODED_PASSWORD@mongo:27017/?authSource=admin"}`. Replace the example credentials using a private editor. Supply the server URI without a database path. Set `database` below to the database named in the app's `MONGODB_URI` (default `smartfaq`). For external MongoDB, use its reachable address, TLS options and authentication database. The source account needs read access to all application collections and their metadata.
2. From the repository root, choose the network that can reach the server. For bundled MongoDB, use the installation's Compose network, usually `<compose-project>_default`. Stop the app with the same Compose files and project name used at installation, for example `docker compose -f compose.yaml -f compose.mongo.yaml stop app`. For external MongoDB, use `docker compose stop app`.
3. Make a new private archive. Run the following in a shell with `set -e` so a failed command stops the procedure.

```sh
set -e
umask 077
private="$HOME/.smartfaq/backups"
database=smartfaq
network=smart-faq_default     # substitute your actual Docker network
archive_dir=$(mktemp -d "$private/backup.XXXXXXXX")
archive_tool() {
  docker run --rm -i --network "$network" \
    -v "$PWD/backend/mongo_archive.sh:/run/archive.sh:ro" \
    -v "$1:/run/tools.json:ro" mongo:8.0 \
    sh /run/archive.sh "$2" "$database" /run/tools.json
}
archive_tool "$private/source.json" backup > "$archive_dir/database.partial"
mv "$archive_dir/database.partial" "$archive_dir/database.archive.gz"
(cd "$archive_dir" && shasum -a 256 database.archive.gz > SHA256SUMS)
```

Restart the original app after a successful backup (or explicitly resume it after investigating a failed dump). Treat a partial file as incomplete. Store the archive and checksum together in protected off-host storage. The archive contains FAQ content and visitor questions. Store admin configuration, database credentials and TLS material separately in your secret backup. The database archive alone cannot recreate those credentials.

**Restore drill.** Provision a fresh compatible MongoDB instance with its own storage and credentials. Wait for the recovery server to accept connections from the tools network. Keep it isolated from writers and leave the original database available. Create a separate private `target.json` pointing to the recovery server, with permissions to list and create collections, insert documents and create indexes. Set `network` to a network that can reach that server. Use the same application database name as the backup. Run from the repository root with the function above.

```sh
(cd "$archive_dir" && shasum -a 256 -c SHA256SUMS)
archive_tool "$private/target.json" restore < "$archive_dir/database.archive.gz"
```

The restore refuses a populated destination. If it fails partway, investigate the error and repeat with a fresh empty destination. Start an isolated app using the same application version and a private configuration pointing to the recovered database. Check project names, published and draft FAQs, widget settings, grouped questions and a known public answer for each project. Keep the original installation serving until a planned cutover. For a cutover, keep writers stopped from the final backup through verification, then point the app at the verified recovery database and check `/healthz` before reopening traffic.

## Upgrade an existing installation

Schedule a maintenance window and rehearse on separate storage first. Record the running app image ID or digest, MongoDB server version, feature compatibility version (FCV), Compose files, volume name and private runtime configuration. Preserve the previous app image under a distinct local tag before rebuilding `smartfaq:local`. Keep a copy of the previous deployment configuration with your secrets backup.

1. **Establish a recovery point.** Stop all writers. Follow the backup procedure above, verify its checksum, and restore it onto an empty instance of the source MongoDB version. Compare documents and indexes and check known answers from two projects. Keep the original volume and archive. If you resume writes after rehearsal, take a new verified backup for the actual cutover.
2. **Check the database path.** The automated rehearsal covers a standalone MongoDB 7.0 server at FCV 7.0 moving to 8.0. Check the server with `db.version()` and FCV with `db.adminCommand({getParameter: 1, featureCompatibilityVersion: 1})` in an authenticated admin shell. Follow MongoDB's prerequisites for the exact source and target versions. Stop the standalone cleanly, confirm successful shutdown, then start the approved 8.0 image against the same rehearsal volume. Check that 8.0 starts with FCV 7.0. Schedule enabling 8.0 features separately after a successful observation period. For a managed or replicated external database, follow the provider's topology-specific upgrade procedure. [MongoDB standalone upgrade guide](https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-standalone/)
3. **Upgrade the app.** Load the selected versioned image or build the candidate from the selected revision. With traffic still paused, use the new image to run `python migrate_default_project.py` once against the target. Use the same Compose project name, database URI and files as the installation. For bundled MongoDB the command is `docker compose -f compose.yaml -f compose.mongo.yaml run --rm --pull never app python migrate_default_project.py`. Use just `-f compose.yaml` for external MongoDB. The migration assigns unscoped FAQs to the default project and ensures the expected indexes exist. A second run should produce no further changes.
4. **Verify before reopening traffic.** Start the candidate app with `up -d --no-build --pull never --wait` using the same Compose files. Check readiness, project names, published and draft FAQs, settings, and unresolved question counts. Ask a known question with different answers in two projects. A healthy process alone cannot establish that the correct database was upgraded.

**If the app fails:** Keep writers stopped. Switching back to the recorded application image on the upgraded database is appropriate only when the old app supports the running server and the persisted document format, including any new writes. Test that combination on the rehearsal copy. For an incompatible or interrupted migration, preserve the failed volume for inspection. Follow the restore procedure above on a fresh, compatible server with separate storage, start the previous app against it, and verify the project data and public answers before cutover. Writes accepted after the backup need separate reconciliation.

**If MongoDB fails:** Use the verified pre-upgrade archive on a fresh instance of the previous server version. Never attach the older server binary to the upgraded volume as a rollback shortcut. The rehearsal tests fresh-volume recovery and keeps FCV at 7.0 on the upgraded copy. It covers the standalone path only.

The [upgrade rehearsal](../.github/workflows/upgrade.yml) builds the first packaged app (`f7d4235`) and the candidate revision. Its job log records the MongoDB patch versions, FCVs and image digests for each run.

## Browser access and reverse proxies

Serve the dashboard and API from the same HTTPS origin where possible. The
default permits same-origin administration and grants no cross-origin admin
access. For a separately hosted trusted dashboard, set
`ADMIN_TRUSTED_ORIGINS` in the private runtime environment to a comma-separated
list of exact origins, for example `https://admin.example.com`. Include the
scheme and non-default port where applicable, with no path or trailing slash.
For local Vite development use `http://localhost:5173` (or the exact host and
port in your browser). Restart the backend after changing the setting. Invalid
origins and wildcards are rejected. Do not add visitor website origins here.
The dashboard must also be configured to point to the API origin.

Admin routes use bearer authentication. CORS controls browser access to
responses and does not authenticate callers or prevent direct HTTP requests.
Public ask, widget assets and public widget settings remain available to
independent sites without credentials. The admin page cannot be framed;
public widget pages allow HTTP(S) ancestors for inline and floating embeds.
A host site's own CSP must permit the service in its script, style, connect
and frame policies. HTTPS hosts must use an HTTPS Smart-FAQ URL.

Terminate TLS at a trusted reverse proxy, redirect HTTP to HTTPS, preserve the
external host and scheme when forwarding, and restrict direct access to the
application port. Configure trusted proxy headers only for your proxy addresses.
Keep the entire response headers intact, especially Content-Security-Policy
and X-Frame-Options. If adding a proxy CSP, ensure it permits the widget's
frame ancestors on `/widget/`; multiple CSP policies intersect. Avoid a global
DENY framing header on widget documents. Protect admin access and secrets at
the deployment boundary and keep MongoDB private.

### Browser threat model and limitations

The policy limits malicious sites reading admin API responses in a browser
and framing the admin interface for clickjacking. Bearer tokens and server-side
authorization still protect admin operations. Public embeds intentionally work
on arbitrary HTTP(S) sites, so public endpoints remain accessible to attackers.
This policy does not prevent token theft, XSS, direct API abuse or traffic
floods. Those controls are tracked separately in Phase 7. Development servers
and reverse proxies must supply their own response headers when serving the
admin UI directly; the application applies framing headers to responses it serves.

## Administrator sessions and login protection

The single administrator signs in with a password checked against the
configured PBKDF2 hash. The API issues an HS256 bearer JWT with the configured
administrator as subject and a two-hour expiry. Protected endpoints require
a valid signature, expiry and matching subject. Rotate `JWT_SECRET_KEY` to
invalidate all outstanding tokens after a suspected compromise. Changing the
password alone does not invalidate existing tokens. The recovery utility rotates the key on password reset. See the [administrator recovery guide](admin-recovery.md).

The dashboard stores the token in tab-scoped session storage, removes legacy
local-storage tokens and clears its session on logout or expiry. A reload in
the same tab retains a valid session. Closing the tab normally ends the browser
session. Logout removes the local copy; a previously stolen token remains valid
until expiry or signing-key rotation. Browser session restoration can retain
session storage. Protect the dashboard against script injection and use HTTPS.
Bearer tokens are sent explicitly in the Authorization header, not cookies.
Browsers do not automatically attach them to cross-site requests, limiting CSRF
exposure. CORS remains a browser access policy. Never put tokens in URLs.

Five failed credential checks within a fixed 60-second window block further
login attempts until the window ends. Responses use HTTP 429 and Retry-After.
Successful sign-in clears the counter. The counter is shared across the
administrator endpoint within one application process, including concurrent
requests. It resets on restart. This intentionally avoids trusting client IP
headers and can temporarily block the legitimate administrator during an attack.
Run one application worker for this protection. Multiple workers or replicas
have independent counters; use a trusted reverse-proxy login rate limit before
scaling out. Restrict dashboard access at the proxy where practical. Avoid
logging Authorization headers, request bodies or private environment values.


## Public search limits

POST /ask accepts at most 8,192 body bytes, 1,000 question characters
and 128 project identifier characters. Oversized bodies receive 413 and
invalid fields receive 422 before retrieval or inbox writes. These limits
apply equally to REST and embedded widgets. Keep questions within these limits
when integrating.

Each application process admits up to 60 valid searches in a sliding
60-second window and two simultaneous retrievals. All projects and clients
share this budget. Excess requests receive 429 with Retry-After in seconds.
Capacity rejection suggests retrying after one second. A window rejection
reports the time until the oldest admitted request expires. Clients should
respect this delay and avoid immediate retry loops.

The limiter uses a lock and memory in the application process. It has no
external storage dependency. An unexpected limiter failure fails the request
with a server error before retrieval. Restarting the process resets its
budget. With multiple workers or replicas each has an independent budget.
For a single shared deployment-wide limit, enforce a corresponding limit at
a trusted reverse proxy. Configure that proxy to accept client addresses only
from explicitly trusted upstream proxies, strip incoming forwarding headers
and set its own. Restrict direct access to the application. The application
never uses X-Forwarded-For or other forwarding headers for its budget.
Global sharing can temporarily limit legitimate traffic during a flood.

## Project authorization and public visibility

One installation administrator controls all projects. A valid administrator
session grants access to all project management endpoints. The project
parameter selects the resource context for an operation. FAQ mutations and
inbox reviews are scoped to that context, including links to existing FAQs.
Widget settings writes select the project in the URL.

Public project IDs are routing identifiers. They are visible in widget
snippets and REST requests and provide no authentication or secrecy.
Public search returns matching published FAQs for the requested project.
Legacy FAQs without a publication flag are treated as published for
compatibility. Explicitly unpublished FAQs and malformed publication flags
are excluded. Public widget settings expose the widget configuration for
the selected project. The inbox and administrative FAQ lists require an
administrator session. Do not store confidential information in published
FAQs or public widget settings.
