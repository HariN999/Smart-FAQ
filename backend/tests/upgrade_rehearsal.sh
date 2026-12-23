#!/usr/bin/env bash
# Disposable Docker resources only. No published ports, host DB mounts or operator settings.
set -euo pipefail
umask 077
private=$(mktemp -d)
network=$(docker network create --internal "faq-upgrade-$(basename "$private")")
prefix="faq-$(basename "$private")"
app="$prefix-app"
previous=intellifaq:previous
candidate=intellifaq:candidate

volumes=()
cleanup() {
  if [[ $1 != 0 ]]; then docker logs --tail 30 "$app" >&2 || true; fi
  for name in "$app" "$prefix-source" "$prefix-upgrade" "$prefix-recovery"; do
    if docker container inspect "$name" >/dev/null 2>&1; then docker rm -fv "$name" >/dev/null; fi
  done
  for volume in "${volumes[@]}"; do docker volume rm "$volume" >/dev/null; done
  docker network rm "$network" >/dev/null
  rm -rf -- "$private"
}
trap 'cleanup $?' EXIT
for role in source upgrade recovery; do volumes+=("$(docker volume create)"); done

# All three servers use the same temporary credentials, on three different volumes.
password=$(openssl rand -hex 32)
printf 'MONGO_INITDB_ROOT_USERNAME=operator\nMONGO_INITDB_ROOT_PASSWORD=%s\n' "$password" > "$private/mongo.env"
docker run --rm --network none "$previous" python -c '
import secrets
from passlib.hash import pbkdf2_sha256
print("ADMIN_USERNAME=operator")
print("ADMIN_PASSWORD_HASH=" + pbkdf2_sha256.hash(secrets.token_hex(32)))
print("JWT_SECRET_KEY=" + secrets.token_hex(32))
' > "$private/admin.env"

start_db() {
  local host=$1 image=$2 volume=$3
  docker run -d --name "$prefix-$host" --network "$network" --network-alias "$host" \
    --env-file "$private/mongo.env" -v "$volume:/data/db" "$image" >/dev/null
  printf 'MONGODB_URI=mongodb://operator:%s@%s:27017/intellifaq?authSource=admin\n' "$password" "$host" > "$private/$host.env"
  printf '{"uri":"mongodb://operator:%s@%s:27017/?authSource=admin"}\n' "$password" "$host" > "$private/$host.json"
  app_cmd "$candidate" "$host" python -c 'from database import client; client.admin.command("ping")'
}

app_cmd() {
  local image=$1 host=$2
  shift 2
  docker run --rm -i --network "$network" --env-file "$private/$host.env" "$image" "$@"
}

archive() {
  docker run --rm -i --network "$network" -v "$PWD/backend/mongo_archive.sh:/run/archive.sh:ro" \
    -v "$private/$1.json:/run/tools.json:ro" mongo:8.0 sh /run/archive.sh "$2" intellifaq /run/tools.json
}

snapshot() {
  app_cmd "$1" "$2" python - snapshot < backend/tests/recovery_data.py
}

check_server() {
  app_cmd "$candidate" "$1" python - "$2" "$3" <<'PY'
import sys
from database import client
version = client.server_info()["version"]
fcv = client.admin.command({"getParameter": 1, "featureCompatibilityVersion": 1})["featureCompatibilityVersion"]
assert version.startswith(sys.argv[1] + "."), version
assert fcv == {"version": sys.argv[2]}, fcv
print("MongoDB", version, "FCV", fcv["version"])
PY
}

check_answers() {
  local image=$1 host=$2
  docker run -d --name "$app" --network "$network" --env-file "$private/admin.env" \
    --env-file "$private/$host.env" "$image" >/dev/null
  docker exec -i "$app" python - "$second_project" <<'PY'
import json, sys, time
from urllib.error import URLError
from urllib.request import Request, urlopen
origin = "http://127.0.0.1:8000"
for attempt in range(60):
    try:
        with urlopen(origin + "/openapi.json", timeout=2):
            break
    except URLError:
        if attempt == 59:
            raise
        time.sleep(1)
for project, expected in [("default", "Nine on weekdays."), (sys.argv[1], "The second library opens at noon.")]:
    payload = {"project_id": project, "question": "When does the library open?"}
    request = Request(origin + "/ask", json.dumps(payload).encode(), {"Content-Type": "application/json"})
    with urlopen(request, timeout=45) as response:
        actual = json.load(response)["answer"]
    assert actual == expected, (project, actual)
PY
  docker stop "$app" >/dev/null
  docker rm "$app" >/dev/null
}

start_db source mongo:7.0 "${volumes[0]}"
check_server source 7.0 7.0
app_cmd "$previous" source python migrate_default_project.py
app_cmd "$previous" source python - <<'PY'
from database import db
db.faqs.insert_one({"project_id": "default", "published": True, "question": "When does the library open?", "answer": "Nine on weekdays."})
# A historical draft exercises the one documented migration change.
db.faqs.insert_one({"question": "Historic draft?", "answer": "Awaiting review", "published": False})
PY
second_project=$(app_cmd "$previous" source python - seed < backend/tests/recovery_data.py)
check_answers "$previous" source
snapshot "$previous" source > "$private/before.json"
archive source backup > "$private/database.archive.gz"
(cd "$private" && sha256sum database.archive.gz > SHA256SUMS && sha256sum -c SHA256SUMS)

# Restore and compare before touching the rehearsal volume. The source stays quiescent.
upgrade_volume=${volumes[1]}
start_db upgrade mongo:7.0 "$upgrade_volume"
archive upgrade restore < "$private/database.archive.gz"
snapshot "$previous" upgrade > "$private/restored.json"
cmp "$private/before.json" "$private/restored.json"
check_server upgrade 7.0 7.0
docker stop --time 90 "$prefix-upgrade" >/dev/null
test "$(docker inspect -f '{{.State.ExitCode}}' "$prefix-upgrade")" = 0
docker rm -v "$prefix-upgrade" >/dev/null
start_db upgrade mongo:8.0 "$upgrade_volume"
check_server upgrade 8.0 7.0

app_cmd "$candidate" upgrade python migrate_default_project.py
snapshot "$candidate" upgrade > "$private/migrated.json"
python3 - "$private/before.json" "$private/migrated.json" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    expected = json.load(f)
legacy, = [faq for faq in expected["faqs"]["documents"] if "project_id" not in faq]
legacy["project_id"] = "default"
with open(sys.argv[2]) as f:
    assert expected == json.load(f), "Migration changed other documents or indexes"
PY
app_cmd "$candidate" upgrade python migrate_default_project.py
snapshot "$candidate" upgrade > "$private/retried.json"
cmp "$private/migrated.json" "$private/retried.json"
check_answers "$candidate" upgrade
# Only the application is switched back. The server binary and data stay at 8.0.
check_answers "$previous" upgrade

# Simulate an interrupted migration after its first durable write on the upgrade copy.
status=0
app_cmd "$candidate" upgrade python - <<'PY' || status=$?
from database import db
result = db.projects.update_one({"_id": "default"}, {"$set": {"name": "Interrupted migration"}})
assert result.modified_count == 1
raise SystemExit(42)
PY
test "$status" = 42
start_db recovery mongo:7.0 "${volumes[2]}"
(cd "$private" && sha256sum -c SHA256SUMS)
archive recovery restore < "$private/database.archive.gz"
snapshot "$previous" recovery > "$private/recovered.json"
cmp "$private/before.json" "$private/recovered.json"
check_server recovery 7.0 7.0
check_answers "$previous" recovery
snapshot "$previous" source > "$private/source-after.json"
cmp "$private/before.json" "$private/source-after.json"
docker image inspect mongo:7.0 mongo:8.0 --format '{{index .RepoDigests 0}}'
echo "Verified backup, upgrade, migration retry, application rollback and fresh-volume recovery."
