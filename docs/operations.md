# IntelliFAQ operator guide

## Choose a version

The preview distribution is a Linux AMD64 OCI archive produced by the
[Versioned distribution workflow](https://github.com/HariN999/intellifaq/actions/workflows/distribution.yml). Each build
has an `intellifaq:0.6.0-preview.<revision>` tag. The artifact contains the OCI
archive, its manifest, the manifest digest, the image configuration digest,
Compose files, recovery helper, operator documentation and SHA-256 checksums. The manifest digest identifies the image content. The tag
selects a local name. Preview artifacts are retained for seven days in GitHub
Actions and require access to the workflow run. They have no public registry
location. For historical packages, use the artifact name and archive filename from that run and follow its bundled guide. Record the run URL and retain a verified copy in your own artifact
storage for long-term use.

Use native Linux AMD64 with Docker Engine, Compose 2.30 or later, Skopeo,
Python 3 (only for image integrity verification), OpenSSL, curl and coreutils.
Allow disk space for the OCI archive, extracted image and MongoDB data. Start
with the unverified pilot estimate of 2 vCPU and 4 GiB RAM; see
[staging performance](staging-performance.md). A browser is needed for dashboard
and widget operation. Git and Node.js are not required. Install GitHub CLI only
if downloading via that CLI. On an AMD64 Linux host, download the `intellifaq-linux-amd64` artifact from a
successful Versioned distribution run for the desired revision. Replace
`RUN_ID` with that run's ID. Authenticate the GitHub CLI if required, or download and extract the artifact
from the run's web page. A separately supplied verified copy also works.
Obtain the artifact or expected digest from a trusted maintainer; checksums
alone cannot establish publisher authenticity.

```sh
gh run download RUN_ID --repo HariN999/intellifaq --name intellifaq-linux-amd64 --dir distribution
cd distribution
sha256sum -c SHA256SUMS
skopeo inspect --raw oci-archive:intellifaq.oci.tar > checked-manifest.json
cmp manifest.json checked-manifest.json
. ./image.env
test "sha256:$(sha256sum manifest.json | cut -d' ' -f1)" = "$IMAGE_DIGEST"
test "$(python3 -c 'import json; print(json.load(open("manifest.json"))["config"]["digest"])')" = "$CONFIG_DIGEST"
skopeo copy --format v2s2 oci-archive:intellifaq.oci.tar "docker-daemon:$INTELLIFAQ_IMAGE"
skopeo inspect --config oci-archive:intellifaq.oci.tar > oci-config.json
docker image inspect "$INTELLIFAQ_IMAGE" > docker-config.json
python3 - <<'PYVERIFY'
import json
with open("oci-config.json") as source, open("docker-config.json") as loaded:
    expected = json.load(source)
    actual, = json.load(loaded)
assert expected["rootfs"]["diff_ids"] == actual["RootFS"]["Layers"]
assert expected["config"]["Labels"] == actual["Config"]["Labels"]
PYVERIFY
test "$(docker image inspect "$INTELLIFAQ_IMAGE" --format '{{.Os}}/{{.Architecture}}')" = "$PLATFORM"
export INTELLIFAQ_IMAGE
```

Stay in the extracted distribution directory for all Compose and recovery
commands. It contains the revision-matched operator files; no source checkout
or application build is required. Older preview artifacts without these files
are not standalone packages. ARM hosts require AMD64 emulation and have not
been verified natively.
For a preview install, use `--no-build --pull never` with Compose startup
so the loaded image is used. Pass `--pull never` to Compose run commands
for the application. Preserve `INTELLIFAQ_IMAGE` in the operator environment
for subsequent commands. MongoDB images are obtained separately.

## Verified preview

The primary verified installation evidence is
[final distribution run 50495837909](https://github.com/HariN999/intellifaq/actions/runs/50495837909).
It tested merge commit `781ce7f9b504460d45593c5d3eb66c18fe28f821` and produced
[package artifact 17312727265](https://github.com/HariN999/intellifaq/actions/runs/50495837909/artifacts/17312727265)
for `linux/amd64`.

- Preview image `smartfaq:0.6.0-preview.781ce7f9b504`
- Manifest digest `sha256:830864bb06a4509eff898e0b67568a18f799608d1a506c7f84bba77d2086862d`
- Configuration digest `sha256:1efa0fd56aacc7d39d85d0cc3296963141b389c8655ea1ea94a63946432f8567`

The [bundled](https://github.com/HariN999/intellifaq/actions/runs/50495837909/job/155808894330)
and [external](https://github.com/HariN999/intellifaq/actions/runs/50495837909/job/155808894305)
MongoDB jobs downloaded and verified the same OCI artifact and operator
files on separate Linux AMD64 runners. Both passed secure administrator
initialization, health checks, dashboard and FAQ operations, floating and
inline widget integration, inbox resolution, restart persistence, independent
backup restoration, password recovery and safe uninstall/reinstall. Neither
installation built the application. The workflow verifies image layers and
labels after loading.

Earlier successful runs
[50495106836](https://github.com/HariN999/intellifaq/actions/runs/50495106836)
and [49815820269](https://github.com/HariN999/intellifaq/actions/runs/49815820269)
are historical verification of earlier preview artifacts. Use the primary
run above to identify the verified standalone package. Its artifact expires
according to the seven-day workflow retention policy.

The verified installation used disposable data and loopback HTTP.
Independent human acceptance remains outstanding, and Phase 8 is not fully
accepted. Public deployment, production capacity and public release readiness
remain unverified. Registry publication and a stable release remain separate
maintainer decisions. See the [Phase 8 closeout assessment](history/phase-8-closeout.md).

## Configure the installation

For an existing installation, keep its Compose project name, external MongoDB hostname, volume names and private configuration paths. If the checkout directory changes, set `COMPOSE_PROJECT_NAME` to the original project name before running Compose so it reuses the existing volumes and networks.

The preview image includes its embedding model and needs no paid AI API or
external inference service. Source builds are an optional developer workflow
(see the repository README). Create a new private configuration directory
outside the extracted package. Run setup once and choose the admin password at the hidden prompt. This writes the username, password hash and signing key to a file readable by its owner.

```bash
config_dir="$HOME/.config/intellifaq"
mkdir -p "$HOME/.config"
mkdir -m 700 "$config_dir"
docker run --rm -it --platform linux/amd64 --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$config_dir,dst=/config" "$INTELLIFAQ_IMAGE" \
  python setup_admin.py --env-file /config/admin.env init
```

Use a unique Compose project name for each installation. Keep the same name,
image, files and private environment for future operations. Choose one database
mode below. The application listens on loopback at port 8080 by default.

```sh
export INTELLIFAQ_ENV_FILE="$config_dir/admin.env"
export COMPOSE_PROJECT_NAME=intellifaq-pilot
export INTELLIFAQ_PORT=8080
```

For multiple installs, choose different project names, private directories and
ports. Use the same image tag throughout. Acquire the MongoDB 8.0 image before
starting; `--pull never` deliberately prevents automatic pulls during startup.

### Bundled MongoDB

Create a private MongoDB configuration file and append its connection URI to the new application file once. The generated password is hexadecimal, so it can be used in the URI as written.

```bash
export INTELLIFAQ_MONGO_ENV_FILE="$config_dir/mongo.env"
(
  umask 077
  mongo_password="$(openssl rand -hex 32)"
  printf 'MONGO_INITDB_ROOT_USERNAME=intellifaq
MONGO_INITDB_ROOT_PASSWORD=%s
' \
    "$mongo_password" > "$INTELLIFAQ_MONGO_ENV_FILE"
  printf 'MONGODB_URI=mongodb://intellifaq:%s@mongo:27017/intellifaq?authSource=admin
' \
    "$mongo_password" >> "$INTELLIFAQ_ENV_FILE"
)
docker pull mongo:8.0
docker compose -f compose.yaml -f compose.mongo.yaml up -d --wait mongo
docker compose -f compose.yaml -f compose.mongo.yaml run --rm --pull never app python migrate_default_project.py --indexes-only
docker compose -f compose.yaml -f compose.mongo.yaml up -d --no-build --pull never --wait
```

Compose waits for the bundled database before starting the application. MongoDB uses the named `mongo-data` volume and has no published host port. Use the same two Compose files and project name on subsequent runs. Ordinary `down` retains the database volume. `down -v` deletes it. The credentials in `mongo.env` initialize a fresh volume. Changing the file later requires a corresponding MongoDB password rotation.

### External MongoDB

An existing authenticated server must be reachable from inside the app container.
For a separately managed Docker MongoDB, use the included `compose.external.yaml`
overlay and a dedicated Docker network; never publish the database port. The
following example provisions a new disposable database with its own named
volume and credentials. Use unique names, and do not reuse existing operator
data. For production, configure a database-scoped application account and
appropriate TLS; this isolated example uses a root account like the bundled
installation.

```sh
export INTELLIFAQ_EXTERNAL_NETWORK=intellifaq-pilot-db
docker network create "$INTELLIFAQ_EXTERNAL_NETWORK"
docker volume create intellifaq-pilot-external-data
(
  umask 077
  mongo_password="$(openssl rand -hex 32)"
  printf 'MONGO_INITDB_ROOT_USERNAME=intellifaq\nMONGO_INITDB_ROOT_PASSWORD=%s\n' \
    "$mongo_password" > "$config_dir/mongo.env"
  printf 'MONGODB_URI=mongodb://intellifaq:%s@intellifaq-pilot-mongo:27017/intellifaq?authSource=admin\n' \
    "$mongo_password" >> "$INTELLIFAQ_ENV_FILE"
)
docker pull mongo:8.0
docker run -d --name intellifaq-pilot-mongo --network "$INTELLIFAQ_EXTERNAL_NETWORK" \
  --env-file "$config_dir/mongo.env" \
  --mount source=intellifaq-pilot-external-data,target=/data/db mongo:8.0
# Wait for the initialized server to become reachable using the configured account.
docker compose -f compose.yaml -f compose.external.yaml run --rm --no-deps --pull never app \
  python -c 'from database import client; client.admin.command("ping")'
docker compose -f compose.yaml -f compose.external.yaml run --rm --pull never app python migrate_default_project.py --indexes-only
docker compose -f compose.yaml -f compose.external.yaml up -d --no-build --pull never --wait
```

If the ping fails, wait for MongoDB initialization and check its container health
and credentials before retrying. For a reachable existing server instead, add a single `MONGODB_URI` entry to the private application file using the operator-provided address and database name. Use an address reachable from the container. Store values as plain `KEY=value` lines without shell quotes. Compose reads the file as-is, including the dollar signs in the admin password hash.

```bash
docker compose run --rm --pull never app python migrate_default_project.py --indexes-only
docker compose up -d --no-build --pull never --wait
```

Initialize a clean database before serving traffic; `--indexes-only` creates the required query indexes while leaving the database empty (zero projects, zero FAQs, no default project, and no demo data). For a database with existing legacy unscoped FAQs, take a backup before running `python migrate_default_project.py` (without `--indexes-only`), which creates a `default` project only if unscoped FAQs exist and leaves already-scoped projects and FAQs unchanged. After startup, opening `http://localhost:8080/` redirects to [administration](http://localhost:8080/admin/). Standalone project-scoped search remains available at `/widget/?project_id=YOUR_PROJECT_ID`. Compose checks application readiness at `/healthz`, which returns HTTP 503 if MongoDB is unavailable. Check with `curl --fail http://localhost:8080/healthz`. The dashboard is at `/admin/`. Create a website project, add and edit a draft FAQ, publish it, then open Integration to save and copy widget settings and snippets. Paste the floating script and inline iframe into an independent HTML page served on a different local origin. See [widget integration and inbox instructions](../README.md). Unpublish to check fallback, review the unanswered group and publish or link its resolution. The loopback HTTP install is for local operation; use [controlled HTTPS staging](staging-https.md) for TLS and mTLS boundary design before exposing any service.


## Back up and restore the application database

Use a maintenance window. Stop every IntelliFAQ app instance and any other writers to the selected database before the dump. Public questions can write inbox entries and cached embeddings. Keep MongoDB running. Use compatible MongoDB server and Database Tools versions for recovery. The following procedure uses the tools in the same MongoDB 8.0 image as the bundled installation.

1. Prepare a private directory outside the package, for example `$HOME/.intellifaq/backups`, with mode 700. Set `umask 077`. Create a mode-600 `source.json` there containing one field, for example `{"uri":"mongodb://USER:ENCODED_PASSWORD@mongo:27017/?authSource=admin"}`. Replace the example credentials using a private editor. Supply the server URI without a database path. Set `database` below to the database named in the app's `MONGODB_URI` (default `intellifaq`). For external MongoDB, use its reachable address, TLS options and authentication database. The source account needs read access to all application collections and their metadata.
2. From the extracted package directory, choose the network that can reach the server. For bundled MongoDB, use the installation's Compose network, usually `<compose-project>_default`. Stop the app with the same Compose files and project name used at installation, for example `docker compose -f compose.yaml -f compose.mongo.yaml stop app`. For external MongoDB, use `docker compose stop app`.
3. Make a new private archive. Run the following in a shell with `set -e` so a failed command stops the procedure.

```sh
set -e
umask 077
private="$HOME/.intellifaq/backups"
database=intellifaq
network=intellifaq-pilot_default     # substitute your actual Docker network
archive_dir=$(mktemp -d "$private/backup.XXXXXXXX")
archive_tool() {
  docker run --rm -i --network "$network" \
    -v "$PWD/backend/mongo_archive.sh:/run/archive.sh:ro" \
    -v "$1:/run/tools.json:ro" mongo:8.0 \
    sh /run/archive.sh "$2" "$database" /run/tools.json
}
archive_tool "$private/source.json" backup > "$archive_dir/database.partial"
mv "$archive_dir/database.partial" "$archive_dir/database.archive.gz"
(cd "$archive_dir" && sha256sum database.archive.gz > SHA256SUMS)
```

Restart the original app after a successful backup (or explicitly resume it after investigating a failed dump). Treat a partial file as incomplete. Store the archive and checksum together in protected off-host storage. The archive contains FAQ content and visitor questions. Store admin configuration, database credentials and TLS material separately in your secret backup. The database archive alone cannot recreate those credentials.

**Restore drill.** Provision a fresh compatible MongoDB instance with its own storage and credentials. Wait for the recovery server to accept connections from the tools network. Keep it isolated from writers and leave the original database available. Create a separate private `target.json` pointing to the recovery server, with permissions to list and create collections, insert documents and create indexes. Set `network` to a network that can reach that server. Use the same application database name as the backup. Run from the extracted package directory with the function above.

```sh
(cd "$archive_dir" && sha256sum -c SHA256SUMS)
archive_tool "$private/target.json" restore < "$archive_dir/database.archive.gz"
```

Do not run the default-project migration or start the target app before the restore; the destination must be empty. The restore refuses a populated destination. If it fails partway, investigate the error and repeat with a fresh empty destination. Start an isolated app using the same application version and a private configuration pointing to the recovered database. Check project names, published and draft FAQs, widget settings, grouped questions and a known public answer for each project. Keep the original installation serving until a planned cutover. For a cutover, keep writers stopped from the final backup through verification, then point the app at the verified recovery database and check `/healthz` before reopening traffic.

## Stop, restart and uninstall safely

Use the same project name and Compose files for all commands. For bundled
MongoDB use `-f compose.yaml -f compose.mongo.yaml`; for the separate Docker
database example use `-f compose.yaml -f compose.external.yaml`. For a
reachable independent server use `-f compose.yaml`.

Stop with `docker compose <files> stop`; resume with
`docker compose <files> up -d --no-build --pull never --wait`. For safe
uninstallation use `docker compose <files> down` without `-v`. This removes
the app containers and Compose network and retains bundled MongoDB's named
volume. The external database and its own storage are independently managed.
Verify the volume still exists with `docker volume ls`. Retain private
configuration, archive, image and project name if reinstalling. Reinstall
with the same files, image and credentials. Never delete volumes or use
`down -v` unless you explicitly intend permanent data deletion and have
verified a backup. Remove the local app image separately only if no other
installation uses it.

For startup failures check `docker compose <files> ps` and private
`docker compose <files> logs --tail=80 app`. Confirm the image tag, database
reachability, file permissions, private credentials and port availability.
Do not publish environment values or logs containing credentials. For lost
administrator access follow [administrator recovery](admin-recovery.md).

## Embedding format, upgrades, and rollback

Production retrieval embeds `f"{question} {answer}"` using `sentence-transformers/all-MiniLM-L6-v2@1110a243fdf4706b3f48f1d95db1a4f5529b4d41` with format tag `qa_v1` (`MODEL_KEY` includes `#qa_v1` and each cached document stores `format: "qa_v1"`, `question`, `answer`, and the `384`-dim `vector`).

- **Upgrade from older `Q-only` installations:** No destructive migration is required. Old cached embeddings lack `#qa_v1`, `format: "qa_v1"`, and `answer`, so they are rejected and lazily regenerated on public `/ask` traffic. Administrator `test-search` remains strictly read-only and never persists regenerated vectors.
- **Rollback to an older release:** Older builds compare `embedding.model` against the untagged key and therefore ignore `#qa_v1` embeddings and lazily regenerate `Q-only` vectors.
- **Token and language limits:** MiniLM truncates embedding input beyond `256` tokens (stored and returned answers stay intact and untruncated) and is English-focused. Questions are placed first in the embedding text.
- **Invalidation and ranking:** Editing either `question` or `answer` invalidates the cached embedding atomically; publication toggles preserve compatible embeddings. Matches require rounded cosine similarity `>= 0.425` and (when ≥2 published FAQs exist) top-two margin `>= 0.06`, ranked deterministically by `(-rounded_score, str(_id))`.

## Upgrade an existing installation

The historical v1.0.0 application selected the database named `smartfaq` in code. A new IntelliFAQ installation defaults to `intellifaq`. When rehearsing an upgrade, put the restored database name explicitly in the path of `MONGODB_URI` and verify its collection counts before running the migration.

Schedule a maintenance window and rehearse on separate storage first. Record the running app image ID or digest, MongoDB server version, feature compatibility version (FCV), Compose files, volume name and private runtime configuration. Preserve the previous app image under a distinct local tag before rebuilding `intellifaq:local`. Keep a copy of the previous deployment configuration with your secrets backup.

1. **Establish a recovery point.** Stop all writers. Follow the backup procedure above, verify its checksum, and restore it onto an empty instance of the source MongoDB version. Compare documents and indexes and check known answers from two projects. Keep the original volume and archive. If you resume writes after rehearsal, take a new verified backup for the actual cutover.
2. **Check the database path.** The automated rehearsal covers a standalone MongoDB 7.0 server at FCV 7.0 moving to 8.0. Check the server with `db.version()` and FCV with `db.adminCommand({getParameter: 1, featureCompatibilityVersion: 1})` in an authenticated admin shell. Follow MongoDB's prerequisites for the exact source and target versions. Stop the standalone cleanly, confirm successful shutdown, then start the approved 8.0 image against the same rehearsal volume. Check that 8.0 starts with FCV 7.0. Schedule enabling 8.0 features separately after a successful observation period. For a managed or replicated external database, follow the provider's topology-specific upgrade procedure. [MongoDB standalone upgrade guide](https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-standalone/)
3. **Upgrade the app.** Load the selected versioned image or build the candidate from the selected revision. With traffic still paused, use the new image to run `python migrate_default_project.py` once against the target. Use the same Compose project name, database URI and files as the installation. For bundled MongoDB the command is `docker compose -f compose.yaml -f compose.mongo.yaml run --rm --pull never app python migrate_default_project.py`. Use the same files as the external installation (including the external network overlay when used). The migration ensures the expected indexes exist and creates the default project only if unscoped legacy FAQs exist. A second run should produce no further changes.
4. **Verify before reopening traffic.** Start the candidate app with `up -d --no-build --pull never --wait` using the same Compose files. Check readiness, project names, published and draft FAQs, settings, and unresolved question counts. Ask a known question with different answers in two projects. A healthy process alone cannot establish that the correct database was upgraded.

**If the app fails:** Keep writers stopped. Switching back to the recorded application image on the upgraded database is appropriate only when the old app supports the running server and the persisted document format, including any new writes. Test that combination on the rehearsal copy. For an incompatible or interrupted migration, preserve the failed volume for inspection. Follow the restore procedure above on a fresh, compatible server with separate storage, start the previous app against it, and verify the project data and public answers before cutover. Writes accepted after the backup need separate reconciliation.

**If MongoDB fails:** Use the verified pre-upgrade archive on a fresh instance of the previous server version. Never attach the older server binary to the upgraded volume as a rollback shortcut. The rehearsal tests fresh-volume recovery and keeps FCV at 7.0 on the upgraded copy. It covers the standalone path only.

The [upgrade rehearsal](https://github.com/HariN999/intellifaq/actions/workflows/upgrade.yml) builds the pre-Stage-4.2 Q-only app (`e863715`) and the candidate revision. Its job log records the MongoDB patch versions, FCVs and image digests for each run.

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

For split-host installations, set `INTELLIFAQ_PUBLIC_WIDGET_ORIGIN` in the backend runtime environment to the canonical public HTTPS origin, for example `https://faq.example.org`. Restart the app and reload the dashboard. This setting changes the addresses in the floating and inline snippets. Leave it unset for a shared host to keep using the configured service URL. Operators must configure DNS, TLS and the public proxy route allowlist separately. Existing snippets on other websites must be recopied if their hostname changes.

Admin routes use bearer authentication. CORS controls browser access to
responses and does not authenticate callers or prevent direct HTTP requests.
Public ask, widget assets and public widget settings remain available to
independent sites without credentials. The admin page cannot be framed;
public widget pages allow HTTP(S) ancestors for inline and floating embeds.
A host site's own CSP must permit the service in its script, style, connect
and frame policies. HTTPS hosts must use an HTTPS IntelliFAQ URL.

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
