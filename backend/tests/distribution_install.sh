#!/usr/bin/env bash
# Exercise a previously loaded image. Never build the application here.
set -euo pipefail
umask 077
: "${SMARTFAQ_IMAGE:?Load the distributed image first}"
private=$(mktemp -d)
export SMARTFAQ_ENV_FILE="$private/app.env"
export SMARTFAQ_MONGO_ENV_FILE="$private/mongo.env"
compose=(docker compose -f compose.yaml)
if [[ "$DATABASE_MODE" == bundled ]]; then compose+=(-f compose.mongo.yaml); fi
cleanup() {
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  docker rm -fv faq-distribution-external >/dev/null 2>&1 || true
  rm -rf -- "$private"
}
trap cleanup EXIT
export SMOKE_PASSWORD="$(openssl rand -hex 24)"
echo "::add-mask::$SMOKE_PASSWORD"
hash=$(docker run --rm -e SMOKE_PASSWORD "$SMARTFAQ_IMAGE" python -c 'import os; from passlib.hash import pbkdf2_sha256; print(pbkdf2_sha256.hash(os.environ["SMOKE_PASSWORD"]))')
jwt=$(openssl rand -hex 32)
password=$(openssl rand -hex 32)
echo "::add-mask::$hash"
echo "::add-mask::$jwt"
echo "::add-mask::$password"
printf 'MONGO_INITDB_ROOT_USERNAME=smartfaq\nMONGO_INITDB_ROOT_PASSWORD=%s\n' "$password" > "$SMARTFAQ_MONGO_ENV_FILE"
host=mongo
if [[ "$DATABASE_MODE" == external ]]; then host=faq-distribution-external; fi
printf 'ADMIN_USERNAME=ci\nADMIN_PASSWORD_HASH=%s\nJWT_SECRET_KEY=%s\nMONGODB_URI=mongodb://smartfaq:%s@%s:27017/smartfaq?authSource=admin\n' \
  "$hash" "$jwt" "$password" "$host" > "$SMARTFAQ_ENV_FILE"
if [[ "$DATABASE_MODE" == bundled ]]; then
  docker pull mongo:8.0
fi
if [[ "$DATABASE_MODE" == external ]]; then
  "${compose[@]}" create --no-build --pull never app
  docker run -d --name "$host" --network "${COMPOSE_PROJECT_NAME}_default" --env-file "$SMARTFAQ_MONGO_ENV_FILE" mongo:8.0
  docker run --rm --network "${COMPOSE_PROJECT_NAME}_default" --env-file "$SMARTFAQ_ENV_FILE" "$SMARTFAQ_IMAGE" \
    python -c 'from database import client; client.admin.command("ping")'
fi
"${compose[@]}" run --rm --pull never app python migrate_default_project.py
"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 120
npm install --prefix "$private/browser" --no-save --ignore-scripts --no-audit playwright-core@1.66.0
NODE_PATH="$private/browser/node_modules" node --test backend/tests/docker_image.cjs
"${compose[@]}" stop app
"${compose[@]}" up -d --no-build --pull never --force-recreate --no-deps --wait --wait-timeout 120 app
curl --fail --silent --show-error http://localhost:18080/ask -H 'Content-Type: application/json' \
  -d '{"question":"When does the library open?","project_id":"default"}' |
  python3 -c 'import json,sys; assert json.load(sys.stdin)["answer"] == "The library opens at nine."'
echo "Verified $DATABASE_MODE installation and persisted answer after app recreation."
