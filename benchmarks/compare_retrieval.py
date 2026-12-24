"""Controlled same-runner Linux AMD64 comparison: pre-Stage-4.2 Q-only vs qa_v1.

Preserves production SearchBudget limits (60 req/60s, 2 concurrent) by batching
50 requests per window with a 62s cooldown inside the same long-lived container.
"""
import concurrent.futures
import json
import os
from pathlib import Path
import platform
import secrets
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.model_config import LOW_CONFIDENCE_MESSAGE
from benchmarks.http_retrieval import percentile

SIZES = (10, 100, 500, 1000)
LEVELS = (1, 2)
BATCH_SIZE = 50
BATCHES = 2  # ~100 successful warm requests per (variant, size, concurrency)
WINDOW_RESET_S = 62.0
TIMEOUT = 180
REGRESSION_THRESHOLD_PCT = 15.0

DISTINCT_FAQS = [
    ("How do I reset my account password?", "Use the Settings > Security > Reset Password flow."),
    ("What is your refund window for annual plans?", "Annual plans can be refunded within 30 days of billing."),
    ("Where can I download my monthly invoices?", "Invoices are available under Billing > Payment History."),
    ("How do I configure enterprise SAML single sign-on?", "Upload your IdP metadata XML in Admin > Authentication."),
    ("Are electric vehicle chargers available in the visitor lot?", "Six Level 2 chargers sit near the north entrance."),
]
AMBIGUOUS_FAQS = [
    ("What are the standard customer support hours?", "Standard support operates Monday through Friday."),
    ("What are the weekend customer support hours?", "Weekend support operates Saturday mornings."),
]
AMBIGUOUS_QUERY = "When is customer support open?"


def docker(*args, timeout=TIMEOUT, env=None):
    return subprocess.check_output(["docker", *args], text=True, timeout=timeout, env=env).strip()


def wait_for(check, seconds=180):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            if check():
                return
        except (OSError, subprocess.SubprocessError):
            pass
        time.sleep(0.5)
    raise TimeoutError("Comparison service did not become ready")


def ask(url, project_id, question):
    start = time.perf_counter()
    req = urllib.request.Request(
        url,
        data=json.dumps({"project_id": project_id, "question": question}).encode(),
        headers={"Content-Type": "application/json"},
    )
    body = None
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as response:
            body = json.loads(response.read())
            status = response.status
    except urllib.error.HTTPError as exc:
        status = exc.code
        exc.close()
    except (OSError, TimeoutError, ValueError):
        status = 0
    return status, (time.perf_counter() - start) * 1000, body


def build_workload(count):
    """80% distinct answerable queries, 20% intentionally ambiguous queries."""
    workload = []
    for i in range(count):
        if i % 5 == 4:
            workload.append(("ambiguous", AMBIGUOUS_QUERY, LOW_CONFIDENCE_MESSAGE))
        else:
            q, a = DISTINCT_FAQS[i % len(DISTINCT_FAQS)]
            workload.append(("answerable", q, a))
    return workload


def pct_delta(candidate, baseline):
    if baseline in (None, 0) or candidate is None:
        return None
    return round(((candidate - baseline) / baseline) * 100.0, 2)


def summarize(records, elapsed):
    ok = [ms for status, ms, _, _ in records if status == 200]
    rejected = sum(status == 429 for status, _, _, _ in records)
    errors = sum(status not in (200, 429) for status, _, _, _ in records)
    answerable_ok = sum(status == 200 and kind == "answerable" and matched for status, _, kind, matched in records)
    ambiguous_ok = sum(status == 200 and kind == "ambiguous" and matched for status, _, kind, matched in records)
    return {
        "requests": len(records),
        "success": len(ok),
        "http_429": rejected,
        "errors": errors,
        "answerable_expected_hits": answerable_ok,
        "ambiguous_fallback_hits": ambiguous_ok,
        "p50_ms": percentile(ok, 0.50),
        "p95_ms": percentile(ok, 0.95),
        "p99_ms": percentile(ok, 0.99) if len(ok) >= 100 else None,
        "elapsed_s": round(elapsed, 3),
        "success_rps": round(len(ok) / elapsed, 3) if elapsed else 0,
    }


def memory_sample(container):
    try:
        vals = docker(
            "exec", container, "sh", "-c",
            "cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.peak", timeout=10,
        ).split()
        return int(vals[0]), int(vals[1])
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def seed_database(mongo_container, db_name):
    docs_payload = json.dumps({
        "sizes": list(SIZES),
        "distinct": DISTINCT_FAQS,
        "ambiguous": AMBIGUOUS_FAQS,
    })
    script = f"""
const data = {docs_payload};
const d = db.getSiblingDB({json.dumps(db_name)});
d.dropDatabase();
d.faqs.createIndex({{project_id: 1, published: 1}});
for (const size of data.sizes) {{
  const pid = 'cmp-' + size;
  d.projects.insertOne({{_id: pid, name: pid}});
  const docs = [];
  for (const [q, a] of data.distinct) {{
    docs.push({{project_id: pid, question: q, answer: a, published: true}});
  }}
  for (const [q, a] of data.ambiguous) {{
    docs.push({{project_id: pid, question: q, answer: a, published: true}});
  }}
  const filler = size - docs.length;
  for (let i = 0; i < filler; i++) {{
    docs.push({{
      project_id: pid,
      question: 'What is archival policy item ' + i + ' for catalog size ' + size + '?',
      answer: 'Archival policy reference ' + i + ' describes retention and review requirements.',
      published: true,
    }});
  }}
  d.faqs.insertMany(docs);
}}
"""
    docker("exec", mongo_container, "mongosh", "--quiet", "--eval", script)


def embedding_storage_bytes(mongo_container, db_name, project_id):
    script = f"""
const d = db.getSiblingDB({json.dumps(db_name)});
const [row] = d.faqs.aggregate([
  {{ $match: {{ project_id: {json.dumps(project_id)}, embedding: {{ $exists: true, $ne: null }} }} }},
  {{ $group: {{ _id: null, embedded_docs: {{ $sum: 1 }}, total_bytes: {{ $sum: {{ $bsonSize: "$embedding" }} }} }} }},
]).toArray();
const embedded_docs = row ? Number(row.embedded_docs) : 0;
const total_bytes = row ? Number(row.total_bytes) : 0;
print(JSON.stringify({{
  embedded_docs,
  total_bytes,
  avg_bytes: embedded_docs ? Math.round(total_bytes / embedded_docs) : 0,
}}));
"""
    return json.loads(docker("exec", mongo_container, "mongosh", "--quiet", "--eval", script))


def measure_variant(label, image, network, mongo_container, base_env, password_hash, secret):
    results = []
    db_name = "compare_" + label
    seed_database(mongo_container, db_name)
    env = {
        **base_env,
        "ADMIN_USERNAME": "compare",
        "ADMIN_PASSWORD_HASH": password_hash,
        "JWT_SECRET_KEY": secret,
        "MONGODB_URI": f"mongodb://{mongo_container}:27017/{db_name}",
        "OMP_NUM_THREADS": "2",
        "MKL_NUM_THREADS": "2",
    }
    for size in SIZES:
        app = f"intellifaq-cmp-{label}-{size}-{uuid.uuid4().hex[:6]}"
        pid = f"cmp-{size}"
        started = time.perf_counter()
        try:
            docker(
                "run", "-d", "--name", app, "--network", network, "-p", "127.0.0.1::8000",
                "-e", "MONGODB_URI", "-e", "ADMIN_USERNAME", "-e", "ADMIN_PASSWORD_HASH",
                "-e", "JWT_SECRET_KEY", "-e", "OMP_NUM_THREADS", "-e", "MKL_NUM_THREADS",
                image, env=env,
            )
            port = docker("port", app, "8000/tcp").rsplit(":", 1)[1]
            base = f"http://127.0.0.1:{port}"
            wait_for(lambda: urllib.request.urlopen(base + "/healthz", timeout=5).status == 200)
            cold_start_s = round(time.perf_counter() - started, 3)

            samples = []
            stop = threading.Event()

            def sampler():
                while not stop.is_set():
                    val = memory_sample(app)
                    if val:
                        samples.append(val)
                    stop.wait(1.0)

            thread = threading.Thread(target=sampler, daemon=True)
            thread.start()
            try:
                window_start = time.monotonic()
                first_status, first_ms, first_body = ask(base + "/ask", pid, DISTINCT_FAQS[0][0])
                warm_status, warm_ms, _ = ask(base + "/ask", pid, DISTINCT_FAQS[0][0])
                if first_status != 200 or warm_status != 200:
                    raise RuntimeError(f"{label} size={size} initial probe failed: {first_status}/{warm_status}")
                if not first_body or first_body.get("answer") != DISTINCT_FAQS[0][1]:
                    raise RuntimeError(f"{label} size={size} unexpected initial answer: {first_body}")

                storage = embedding_storage_bytes(mongo_container, db_name, pid)
                traffic = []
                workload = build_workload(BATCH_SIZE * BATCHES)
                for level in LEVELS:
                    all_records = []
                    total_elapsed = 0.0
                    for b in range(BATCHES):
                        sleep_for = max(0.0, WINDOW_RESET_S - (time.monotonic() - window_start))
                        if sleep_for > 0:
                            time.sleep(sleep_for)
                        window_start = time.monotonic()
                        chunk = workload[b * BATCH_SIZE:(b + 1) * BATCH_SIZE]
                        batch_start = time.perf_counter()
                        with concurrent.futures.ThreadPoolExecutor(max_workers=level) as pool:
                            def run_item(item):
                                kind, q, expected = item
                                st, ms, body = ask(base + "/ask", pid, q)
                                actual = body.get("answer") if isinstance(body, dict) else None
                                return st, ms, kind, actual == expected
                            all_records.extend(pool.map(run_item, chunk))
                        total_elapsed += time.perf_counter() - batch_start
                    traffic.append({"concurrency": level, **summarize(all_records, total_elapsed)})

                db_timing = json.loads(docker("exec", app, "python", "-c", f"""
import json, time
from database import db
times = []
for _ in range(20):
    s = time.perf_counter()
    list(db.faqs.find({{'project_id': '{pid}', 'published': True}}, {{'question':1,'answer':1,'embedding':1}}))
    times.append((time.perf_counter()-s)*1000)
print(json.dumps({{'mean_ms': round(sum(times)/len(times), 2), 'max_ms': round(max(times), 2)}}))
"""))
            finally:
                stop.set()
                thread.join(timeout=15)
            last = memory_sample(app)
            if last:
                samples.append(last)
            results.append({
                "faq_count": size,
                "cold_start_s": cold_start_s,
                "first_uncached_ms": round(first_ms, 2),
                "warm_probe_ms": round(warm_ms, 2),
                "embedding_storage": storage,
                "db_materialized_query": db_timing,
                "peak_memory_bytes": max((p for _, p in samples), default=None),
                "steady_memory_bytes": samples[-1][0] if samples else None,
                "traffic": traffic,
            })
            print(f"COMPARED {label} size={size} first={first_ms:.1f}ms storage={storage['total_bytes']}B", flush=True)
        finally:
            subprocess.run(["docker", "rm", "-f", app], capture_output=True, timeout=30)
    return results


def main():
    if platform.system() != "Linux" or platform.machine() not in ("x86_64", "AMD64"):
        raise SystemExit("Run this comparison benchmark on native Linux AMD64")
    previous_image = os.environ.get("INTELLIFAQ_PREVIOUS_IMAGE", "intellifaq:compare-previous")
    candidate_image = os.environ.get("INTELLIFAQ_CANDIDATE_IMAGE", "intellifaq:compare-candidate")
    suffix = uuid.uuid4().hex[:10]
    network = f"intellifaq-cmp-{suffix}-net"
    mongo = f"intellifaq-cmp-{suffix}-mongo"
    password = secrets.token_urlsafe(32)
    secret = secrets.token_hex(32)
    pw_hash = docker(
        "run", "--rm", "-e", "CMP_PW", candidate_image, "python", "-c",
        "import os; from passlib.hash import pbkdf2_sha256; print(pbkdf2_sha256.hash(os.environ['CMP_PW']))",
        env={**os.environ, "CMP_PW": password},
    )
    report = {
        "previous_commit": os.environ.get("BASELINE_COMMIT", "e863715aac47c5f8acb305b196be5957dce9bd6f"),
        "candidate_commit": os.environ.get("CANDIDATE_COMMIT", "unknown"),
        "host": {
            "platform": platform.platform(),
            "machine": platform.machine(),
            "logical_cpus": os.cpu_count(),
            "cpuinfo": next((l.split(":", 1)[1].strip() for l in Path("/proc/cpuinfo").read_text().splitlines()
                             if l.startswith("model name")), "unknown") if Path("/proc/cpuinfo").exists() else "unknown",
            "meminfo": Path("/proc/meminfo").read_text().splitlines()[0] if Path("/proc/meminfo").exists() else "unknown",
        },
        "method": {
            "sizes": list(SIZES),
            "concurrency": list(LEVELS),
            "batch_size": BATCH_SIZE,
            "batches_per_level": BATCHES,
            "window_reset_s": WINDOW_RESET_S,
            "production_rate_limits_preserved": True,
            "workload": "80% distinct answerable (5 topics), 20% ambiguous (expected LOW_CONFIDENCE_MESSAGE)",
            "threads": "OMP_NUM_THREADS=2, MKL_NUM_THREADS=2",
            "regression_investigation_threshold_pct": REGRESSION_THRESHOLD_PCT,
        },
        "images": {
            "previous": docker("image", "inspect", previous_image, "--format", "{{.Id}}"),
            "candidate": docker("image", "inspect", candidate_image, "--format", "{{.Id}}"),
        },
    }
    try:
        docker("network", "create", network)
        docker("run", "-d", "--name", mongo, "--network", network, "mongo:8.0")
        wait_for(lambda: docker("exec", mongo, "mongosh", "--quiet", "--eval", "db.adminCommand({ping:1}).ok", timeout=10) == "1")
        report["mongodb"] = docker("exec", mongo, "mongosh", "--quiet", "--eval", "db.version()")
        report["previous"] = measure_variant("previous", previous_image, network, mongo, os.environ, pw_hash, secret)
        report["candidate"] = measure_variant("candidate", candidate_image, network, mongo, os.environ, pw_hash, secret)

        comparisons = []
        investigate = []
        for prev, cand in zip(report["previous"], report["candidate"], strict=True):
            row = {
                "faq_count": cand["faq_count"],
                "cold_start_delta_pct": pct_delta(cand["cold_start_s"], prev["cold_start_s"]),
                "first_uncached_delta_pct": pct_delta(cand["first_uncached_ms"], prev["first_uncached_ms"]),
                "embedding_storage_delta_bytes": cand["embedding_storage"]["total_bytes"] - prev["embedding_storage"]["total_bytes"],
                "embedding_storage_delta_pct": pct_delta(cand["embedding_storage"]["total_bytes"], prev["embedding_storage"]["total_bytes"]),
                "peak_memory_delta_pct": pct_delta(cand["peak_memory_bytes"], prev["peak_memory_bytes"]),
                "steady_memory_delta_pct": pct_delta(cand["steady_memory_bytes"], prev["steady_memory_bytes"]),
                "levels": [],
            }
            for pl, cl in zip(prev["traffic"], cand["traffic"], strict=True):
                p50_d = pct_delta(cl["p50_ms"], pl["p50_ms"])
                p95_d = pct_delta(cl["p95_ms"], pl["p95_ms"])
                flag = any(d is not None and d > REGRESSION_THRESHOLD_PCT for d in (p50_d, p95_d))
                if flag:
                    investigate.append({"faq_count": cand["faq_count"], "concurrency": cl["concurrency"], "p50_delta_pct": p50_d, "p95_delta_pct": p95_d})
                row["levels"].append({
                    "concurrency": cl["concurrency"],
                    "previous_p50_ms": pl["p50_ms"], "candidate_p50_ms": cl["p50_ms"], "p50_delta_pct": p50_d,
                    "previous_p95_ms": pl["p95_ms"], "candidate_p95_ms": cl["p95_ms"], "p95_delta_pct": p95_d,
                    "investigate_over_15pct": flag,
                })
            comparisons.append(row)
        report["comparison"] = comparisons
        report["regressions_to_investigate"] = investigate
        Path("retrieval-comparison.json").write_text(json.dumps(report, indent=2) + "\n")
        print("RETRIEVAL_COMPARISON=" + json.dumps(report["comparison"]), flush=True)
        if any(t["errors"] for s in (*report["previous"], *report["candidate"]) for t in s["traffic"]):
            raise SystemExit("Unexpected HTTP errors in retrieval comparison")
    finally:
        subprocess.run(["docker", "rm", "-f", mongo], capture_output=True, timeout=30)
        subprocess.run(["docker", "network", "rm", network], capture_output=True, timeout=30)


if __name__ == "__main__":
    main()
