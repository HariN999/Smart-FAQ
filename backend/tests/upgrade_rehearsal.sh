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
  for name in "$app" "$prefix-source" "$prefix-upgrade" "$prefix-recovery" "$prefix-qav1recovery"; do
    if docker container inspect "$name" >/dev/null 2>&1; then docker rm -fv "$name" >/dev/null; fi
  done
  for volume in "${volumes[@]}"; do docker volume rm "$volume" >/dev/null; done
  docker network rm "$network" >/dev/null
  rm -rf -- "$private"
}
trap 'cleanup $?' EXIT
for role in source upgrade recovery qav1recovery; do volumes+=("$(docker volume create)"); done

# All servers use the same temporary credentials, on separate volumes.
password=$(openssl rand -hex 32)
admin_password=$(openssl rand -hex 24)
printf 'MONGO_INITDB_ROOT_USERNAME=operator\nMONGO_INITDB_ROOT_PASSWORD=%s\n' "$password" > "$private/mongo.env"
ADMIN_TEST_PASSWORD="$admin_password" docker run --rm --network none -e ADMIN_TEST_PASSWORD "$previous" python -c '
import os, secrets
from passlib.hash import pbkdf2_sha256
print("ADMIN_USERNAME=operator")
print("ADMIN_PASSWORD_HASH=" + pbkdf2_sha256.hash(os.environ["ADMIN_TEST_PASSWORD"]))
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
  local image=$1 host=$2 concurrent=${3:-0}
  docker run -d --name "$app" --network "$network" --env-file "$private/admin.env" \
    --env-file "$private/$host.env" "$image" >/dev/null
  docker exec -i "$app" python - "$second_project" "$concurrent" <<'PY'
import concurrent.futures, json, sys, time
from urllib.error import URLError
from urllib.request import Request, urlopen
origin = "http://127.0.0.1:8000"
second_project = sys.argv[1]
use_concurrent = sys.argv[2] == "1"
for attempt in range(60):
    try:
        with urlopen(origin + "/openapi.json", timeout=2):
            break
    except URLError:
        if attempt == 59:
            raise
        time.sleep(1)

def ask(project, expected):
    payload = {"project_id": project, "question": "When does the library open?"}
    request = Request(origin + "/ask", json.dumps(payload).encode(), {"Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        actual = json.load(response)["answer"]
    assert actual == expected, (project, actual)

pairs = [("default", "Nine on weekdays."), (second_project, "The second library opens at noon.")]
if use_concurrent:
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futs = [pool.submit(ask, project, expected) for project, expected in pairs]
        for fut in futs:
            fut.result()
else:
    for project, expected in pairs:
        ask(project, expected)
PY
  docker stop "$app" >/dev/null
  docker rm "$app" >/dev/null
}

check_embeddings() {
  local host=$1 mode=$2
  app_cmd "$candidate" "$host" python - "$second_project" "$mode" <<'PY'
import json, math, sys
from database import db
from model_config import EMBEDDING_FORMAT, MODEL_NAME, MODEL_REVISION
second_project, mode = sys.argv[1], sys.argv[2]
qonly_key = f"{MODEL_NAME}@{MODEL_REVISION}"
qav1_key = f"{qonly_key}#{EMBEDDING_FORMAT}"
out = {}
for project in ("default", second_project):
    faq = db.faqs.find_one({"project_id": project, "published": True, "question": "When does the library open?"})
    assert faq is not None, project
    emb = faq.get("embedding")
    assert isinstance(emb, dict), (project, type(emb))
    vec = emb.get("vector")
    assert isinstance(vec, list) and len(vec) == 384 and all(isinstance(x, float) and math.isfinite(x) for x in vec), project
    assert emb.get("question") == faq["question"], project
    if mode == "q_only":
        assert emb.get("model") == qonly_key, emb.get("model")
        assert "format" not in emb and "answer" not in emb, emb.keys()
    elif mode == "qa_v1":
        assert emb.get("model") == qav1_key, emb.get("model")
        assert emb.get("format") == EMBEDDING_FORMAT, emb.get("format")
        assert emb.get("answer") == faq["answer"], (emb.get("answer"), faq["answer"])
    else:
        raise ValueError(mode)
    out[str(faq["_id"])] = emb
for draft in db.faqs.find({"published": False}):
    assert "embedding" not in draft, ("Draft unexpectedly has embedding", draft.get("question"))
print(json.dumps(out, sort_keys=True))
PY
}

check_integrity() {
  python3 - "$1" "$2" <<'PY'
import json, sys
def strip_embeddings(snapshot):
    data = json.load(open(snapshot))
    for doc in data.get("faqs", {}).get("documents", []):
        doc.pop("embedding", None)
    return data
assert strip_embeddings(sys.argv[1]) == strip_embeddings(sys.argv[2]), (
    "Non-embedding records or indexes changed between " + sys.argv[1] + " and " + sys.argv[2]
)
PY
}

check_admin_readonly() {
  local host=$1 expected_mode=$2
  local before_emb after_emb
  before_emb=$(check_embeddings "$host" "$expected_mode")
  docker run -d --name "$app" --network "$network" --env-file "$private/admin.env" \
    --env-file "$private/$host.env" "$candidate" >/dev/null
  docker exec -i "$app" python - "$second_project" "$admin_password" <<'PY'
import json, sys, time
from urllib.error import URLError
from urllib.request import Request, urlopen
from database import db
origin = "http://127.0.0.1:8000"
second_project, admin_pw = sys.argv[1], sys.argv[2]
for attempt in range(60):
    try:
        with urlopen(origin + "/openapi.json", timeout=2):
            break
    except URLError:
        if attempt == 59:
            raise
        time.sleep(1)
def req(path, body, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    r = Request(origin + path, json.dumps(body).encode(), headers)
    with urlopen(r, timeout=60) as resp:
        return json.load(resp)
inbox_before = db.unanswered_questions.count_documents({})
token = req("/admin/login", {"username": "operator", "password": admin_pw})["access_token"]
res = req(f"/admin/projects/{second_project}/test-search", {"question": "When does the library open?"}, token)
assert res["matched"] is True and res["answer"] == "The second library opens at noon.", res
draft_res = req(f"/admin/projects/{second_project}/test-search", {"question": "Holiday hours?"}, token)
assert draft_res["matched"] is False and draft_res["answer"] != "Pending review", draft_res
assert db.unanswered_questions.count_documents({}) == inbox_before, "Admin test-search changed inbox"
PY
  docker stop "$app" >/dev/null
  docker rm "$app" >/dev/null
  after_emb=$(check_embeddings "$host" "$expected_mode")
  test "$before_emb" = "$after_emb"
}

check_admin_login() {
  local host=$1
  docker run -d --name "$app" --network "$network" --env-file "$private/admin.env" \
    --env-file "$private/$host.env" "$candidate" >/dev/null
  docker exec -i "$app" python - "$second_project" "$admin_password" <<'PY'
import json, sys, time
from urllib.error import URLError
from urllib.request import Request, urlopen
origin = "http://127.0.0.1:8000"
second_project, admin_pw = sys.argv[1], sys.argv[2]
for attempt in range(60):
    try:
        with urlopen(origin + "/openapi.json", timeout=2):
            break
    except URLError:
        if attempt == 59:
            raise
        time.sleep(1)
login = Request(origin + "/admin/login", json.dumps({"username": "operator", "password": admin_pw}).encode(),
                {"Content-Type": "application/json"})
with urlopen(login, timeout=30) as resp:
    token = json.load(resp)["access_token"]
req = Request(origin + f"/admin/unanswered-questions?project_id={second_project}",
              headers={"Authorization": "Bearer " + token})
with urlopen(req, timeout=30) as resp:
    groups = json.load(resp)
assert any(g["question"] == "Can I borrow maps?" and g["count"] == 2 for g in groups), groups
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
check_embeddings source q_only > "$private/emb-source-qonly.json"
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
if not any(p["_id"] == "default" for p in expected["projects"]["documents"]):
    expected["projects"]["documents"].append({"_id": "default", "name": "Default project"})
    expected["projects"]["documents"].sort(key=lambda doc: doc["_id"])
with open(sys.argv[2]) as f:
    assert expected == json.load(f), "Migration changed other documents or indexes"
PY
app_cmd "$candidate" upgrade python migrate_default_project.py
snapshot "$candidate" upgrade > "$private/retried.json"
cmp "$private/migrated.json" "$private/retried.json"
# Admin read-only test-search rejects Q-only vectors internally without overwriting DB.
check_admin_readonly upgrade q_only
# Concurrent first public /ask requests regenerate valid qa_v1 embeddings without corruption.
check_answers "$candidate" upgrade 1
check_embeddings upgrade qa_v1 > "$private/emb-upgrade-qav1.json"
snapshot "$candidate" upgrade > "$private/after-upgrade.json"
check_integrity "$private/migrated.json" "$private/after-upgrade.json"
# Restart candidate and confirm cached qa_v1 embeddings remain unchanged and reused.
check_answers "$candidate" upgrade
check_embeddings upgrade qa_v1 > "$private/emb-upgrade-qav1-reused.json"
cmp "$private/emb-upgrade-qav1.json" "$private/emb-upgrade-qav1-reused.json"
# Backup current qa_v1 DB and restore into a fresh independent MongoDB 8.0 instance.
archive upgrade backup > "$private/qav1.archive.gz"
(cd "$private" && sha256sum qav1.archive.gz > QAV1_SHA256SUMS && sha256sum -c QAV1_SHA256SUMS)
start_db qav1recovery mongo:8.0 "${volumes[3]}"
archive qav1recovery restore < "$private/qav1.archive.gz"
snapshot "$candidate" qav1recovery > "$private/qav1-restored.json"
cmp "$private/after-upgrade.json" "$private/qav1-restored.json"
check_embeddings qav1recovery qa_v1 > /dev/null
check_answers "$candidate" qav1recovery
check_admin_login qav1recovery
# Roll back to the actual previous Q-only image on the upgraded 8.0 database.
check_answers "$previous" upgrade
check_embeddings upgrade q_only > "$private/emb-rollback-qonly.json"
snapshot "$candidate" upgrade > "$private/after-rollback.json"
check_integrity "$private/migrated.json" "$private/after-rollback.json"
# Re-upgrade to the candidate image and confirm Q-only vectors regenerate cleanly as qa_v1.
check_answers "$candidate" upgrade 1
check_embeddings upgrade qa_v1 > "$private/emb-reupgrade-qav1.json"
snapshot "$candidate" upgrade > "$private/after-reupgrade.json"
check_integrity "$private/migrated.json" "$private/after-reupgrade.json"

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
# Also confirm candidate safely restores/serves the older Q-only backup by regenerating qa_v1.
check_answers "$candidate" recovery
check_embeddings recovery qa_v1 > /dev/null
check_integrity "$private/before.json" "$private/recovered.json"
check_admin_login recovery
snapshot "$previous" source > "$private/source-after.json"
cmp "$private/before.json" "$private/source-after.json"
docker image inspect "$previous" "$candidate" mongo:7.0 mongo:8.0 --format '{{.RepoTags}} {{.Id}} {{.Architecture}} {{.Size}}'
echo "Verified Q-only->qa_v1 upgrade, read-only test-search, concurrent first requests, cache reuse, rollback, re-upgrade, dual-format backup/restore and fresh-volume recovery."
