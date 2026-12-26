# Administrator setup and recovery

IntelliFAQ has one administrator per installation. Control of the private
configuration file or secret manager authorizes credential recovery. The
website has no password-reset endpoint. Keep configuration in a private
directory and back up secrets separately from MongoDB.

## Source installation

From the backend directory with the virtual environment active:

```sh
python setup_admin.py init
python setup_admin.py status
```

The default username is `admin`. Use `init --username NAME` to choose
another. The default command with no subcommand also initializes. Passwords
are entered at hidden prompts and must be at least 12 characters. Initialization
refuses to replace existing administrator settings.

For recovery:

```sh
python setup_admin.py status
python setup_admin.py reset-password
python setup_admin.py set-username NEW_NAME
python setup_admin.py rotate-key
```

Run only the command you need. Changes require confirmation and invalidate
existing sessions when all instances reload the new configuration. Restart
the source API after editing. The utility preserves unrelated settings and
does not connect to MongoDB.

## Docker and Compose

### Official release Compose distribution (`deploy/release/compose.yaml`)

IntelliFAQ intentionally retains server-side terminal recovery (no email resets, OTP, recovery codes, or public reset endpoints). Run these commands from your IntelliFAQ installation directory on the host machine (or over SSH for remote deployments):

```sh
docker compose run --rm setup status
docker compose run --rm setup reset-password
docker compose restart app
```

Resetting the password invalidates existing sessions and preserves all projects and FAQs. Use `setup set-username NEW_NAME` or `setup rotate-key` followed by `docker compose restart app` when needed.

### Source / custom bind-mounted Compose deployments

Use the same private directory used during installation. Mount the directory
so the utility can replace its file atomically. Keep the verified installed image in `INTELLIFAQ_IMAGE`. Use the same
private configuration and Compose project name as installation.

```sh
config_dir="$HOME/.config/intellifaq"
docker run --rm -it --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$config_dir,dst=/config" "$INTELLIFAQ_IMAGE" \
  python setup_admin.py --env-file /config/admin.env status
docker run --rm -it --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$config_dir,dst=/config" "$INTELLIFAQ_IMAGE" \
  python setup_admin.py --env-file /config/admin.env reset-password
```

Recreate the application container with the updated env file. A plain Docker
restart keeps the old environment. With Compose, retain the same project,
files and volumes and recreate only the app, for example
`docker compose -f compose.yaml -f compose.mongo.yaml up -d --no-build --pull never --no-deps --force-recreate --wait app`
for the bundled MongoDB setup. For external MongoDB use the same Compose files as installation, including
`compose.external.yaml` if using the separate Docker network.
Keep the existing `INTELLIFAQ_ENV_FILE` and image settings. Do not remove volumes.

## Externally managed secrets

If administrator variables are injected into the utility environment, it
refuses file changes. Update the owning secret manager. Alternatively, export
the current configuration to a protected staging file in a clean environment,
run the utility there, and import the changed administrator values securely
into the secret manager. Do not print or paste hashes or signing keys into
logs. Roll out the updated values to every application instance.

Environment variables take precedence over the source `.env` file. If changes
appear ineffective, check which configuration your service actually reads.
Status reports override names only. After a failed write, inspect status and
restore a private configuration backup if necessary. A partial or malformed
administrator file requires repair from a trusted backup. Never delete the
database to recover a login.
