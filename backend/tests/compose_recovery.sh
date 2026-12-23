# Sourced by the Compose smoke job with its installation, network and private runtime files.
set -eu -o pipefail
private=$(mktemp -d "$RUNNER_TEMP/recovery.XXXXXXXX")
network="${COMPOSE_PROJECT_NAME}_default"
database=intellifaq

fixture() {
  "${compose[@]}" run --rm -T --no-deps app python - "$1" < backend/tests/recovery_data.py
}

archive_tool() {
  docker run --rm -i --network "$network" \
    -v "$PWD/backend/mongo_archive.sh:/run/archive.sh:ro" \
    -v "$1:/run/tools.json:ro" mongo:8.0 \
    sh /run/archive.sh "$2" "$database" /run/tools.json
}

# Only the temporary test install uses these generated hexadecimal passwords.
for host in "$db_host" recovery-mongo; do
  printf '{"uri":"mongodb://intellifaq:%s@%s:27017/?authSource=admin"}\n' \
    "$mongo_password" "$host" > "$private/$host.json"
done
second_project=$(fixture seed)
"${compose[@]}" stop app
fixture snapshot > "$private/before.json"
archive_tool "$private/$db_host.json" backup > "$private/database.archive.gz"
(cd "$private" && shasum -a 256 database.archive.gz > SHA256SUMS && shasum -a 256 -c SHA256SUMS)

docker run -d --name recovery-mongo --network "$network" \
  --env-file "$INTELLIFAQ_MONGO_ENV_FILE" mongo:8.0
docker run --rm --network "$network" intellifaq:local python -c \
  'from pymongo import MongoClient; MongoClient("mongodb://recovery-mongo:27017", serverSelectionTimeoutMS=60000).admin.command("ping")'
archive_tool "$private/recovery-mongo.json" restore < "$private/database.archive.gz"
if archive_tool "$private/recovery-mongo.json" restore < "$private/database.archive.gz" 2>"$private/refusal.log"; then
  echo 'Restore unexpectedly accepted an occupied database.' >&2
  exit 1
fi
grep -Fq 'Restore requires an empty database' "$private/refusal.log"
fixture snapshot > "$private/source-after.json"
cmp "$private/before.json" "$private/source-after.json"

sed "/^MONGODB_URI=/s/@$db_host:/@recovery-mongo:/" "$INTELLIFAQ_ENV_FILE" > "$private/recovered-app.env"
export INTELLIFAQ_ENV_FILE="$private/recovered-app.env"
fixture snapshot > "$private/after.json"
cmp "$private/before.json" "$private/after.json"

"${compose[@]}" up -d --force-recreate --no-deps --wait --wait-timeout 120 app
check_answer
curl --fail --silent --show-error http://localhost:18080/ask \
  -H 'Content-Type: application/json' \
  -d "{\"question\":\"When does the library open?\",\"project_id\":\"$second_project\"}" |
  python3 -c 'import json,sys; assert json.load(sys.stdin)["answer"] == "The second library opens at noon."'
