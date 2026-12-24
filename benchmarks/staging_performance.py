"""Bounded HTTPS benchmark for a uniquely named disposable staging stack."""
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import platform
import secrets
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.model_config import LOW_CONFIDENCE_MESSAGE
from benchmarks.http_retrieval import percentile
from scripts.test_staging_https import LocalHTTPS

SIZES = (10, 100, 1000)
LEVELS = (1, 2, 4, 8)
BURST = 12
DURATION = 65
INTERVAL = 0.25
TIMEOUT = 15
OUTPUT = Path(os.environ.get("INTELLIFAQ_PERF_REPORT", "staging-performance.json"))

SEED = """
from database import db
for size in (10, 100, 1000):
    pid = 'perf-' + str(size)
    db.projects.insert_one({'_id': pid, 'name': 'Synthetic ' + str(size)})
    db.faqs.insert_many([
        {'project_id': pid, 'question': f'What is policy number {i} for project size {size}?',
         'answer': f'{pid}-answer-{i}', 'published': True}
        for i in range(size)
    ] + [{'project_id': pid, 'question': 'Private draft policy?', 'answer': 'DRAFT-SECRET',
           'published': False}])
db.projects.insert_one({'_id': 'isolation', 'name': 'Isolation'})
db.faqs.insert_one({'project_id': 'isolation', 'question': 'Private draft policy?',
                    'answer': 'OTHER-PROJECT-SECRET', 'published': True})
"""


def summarize(samples, elapsed):
    counts = {key: 0 for key in ("success", "http_429", "timeout", "connection_failure", "unexpected_http")}
    for sample in samples:
        counts[sample["outcome"]] += 1
    ok = [s["ms"] for s in samples if s["outcome"] == "success"]
    return {"requests": len(samples), **counts, "elapsed_s": round(elapsed, 3),
            "success_rps": round(len(ok) / elapsed, 3) if elapsed else 0,
            "p50_ms": percentile(ok, .50), "p95_ms": percentile(ok, .95),
            "p99_ms": percentile(ok, .99) if len(ok) >= 100 else None,
            "p99_note": "requires 100 successes" if len(ok) < 100 else "nearest rank",
            "samples": samples}


def main():
    suffix = uuid.uuid4().hex[:12]
    name = "faq-performance-" + suffix
    image = "intellifaq:performance-" + suffix
    report = {"commit": os.environ.get("BENCH_COMMIT", "unknown"),
              "method": {"sizes": SIZES, "concurrency": LEVELS, "burst_requests": BURST,
                         "sustained_seconds": DURATION, "per_client_pause_seconds": INTERVAL,
                         "sustained_clients": 8, "request_timeout_seconds": TIMEOUT,
                         "percentiles": "nearest rank, HTTP 200 only; p99 requires 100 successes",
                         "limiter": "60 requests/60s, 2 concurrent per process",
                         "data": "synthetic, one draft per project and separate isolation project",
                         "threads": "OMP_NUM_THREADS=2, MKL_NUM_THREADS=2",
                         "cold_start": "app recreation to verified HTTPS health, includes proxy and DB",
                         "first_search": "empty persisted embeddings for each size",
                         "resources": "docker stats sampled every 5 seconds, includes proxy"},
              "scenarios": []}
    if platform.system() != "Linux" or platform.machine() not in ("x86_64", "AMD64"):
        raise SystemExit("Use a native Linux AMD64 runner")
    report["host"] = {"platform": platform.platform(), "logical_cpus": os.cpu_count(),
                      "cpuinfo": Path("/proc/cpuinfo").read_text().split("model name", 1)[-1].splitlines()[0].strip(" :"),
                      "meminfo": Path("/proc/meminfo").read_text().splitlines()[0],
                      "cpu_max": Path("/sys/fs/cgroup/cpu.max").read_text().strip() if Path("/sys/fs/cgroup/cpu.max").exists() else "unavailable",
                      "memory_max": Path("/sys/fs/cgroup/memory.max").read_text().strip() if Path("/sys/fs/cgroup/memory.max").exists() else "unavailable"}
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    password = secrets.token_urlsafe(32)
    with tempfile.TemporaryDirectory(prefix=name) as temp:
        private = Path(temp) / "private"
        subprocess.run(["python3", "scripts/prepare_staging.py", "--directory", str(private)], cwd=ROOT, check=True)
        env = dict(os.environ, INTELLIFAQ_STAGING_DIR=str(private), INTELLIFAQ_STAGING_PORT=str(port),
                   INTELLIFAQ_STAGING_IMAGE=image)
        compose = ["docker", "compose", "-p", name, "-f", "compose.staging.yaml",
                   "-f", "benchmarks/compose.performance.yaml"]

        def run(args, **kwargs):
            return subprocess.run(args, cwd=ROOT, env=env, check=True, timeout=900, **kwargs)

        def dc(args, **kwargs):
            return run(compose + args, **kwargs)

        def output(args):
            return run(args, stdout=subprocess.PIPE, text=True).stdout.strip()

        public_context = None
        admin_context = None

        def request(host, route, method="GET", body=None, token=None, timeout=TIMEOUT):
            start = time.perf_counter()
            conn = LocalHTTPS(host, port, context=admin_context if host == "admin.faq.localhost" else public_context,
                              timeout=timeout)
            headers = {"Content-Type": "application/json"}
            if token:
                headers["Authorization"] = "Bearer " + token
            status, data, outcome = None, None, "connection_failure"
            try:
                conn.request(method, route, None if body is None else json.dumps(body), headers)
                response = conn.getresponse()
                status = response.status
                raw = response.read()
                data = json.loads(raw) if raw else None
                outcome = "success" if status in (200, 201) else "http_429" if status == 429 else "unexpected_http"
            except (TimeoutError, socket.timeout):
                outcome = "timeout"
            except (OSError, http.client.HTTPException, ValueError):
                outcome = "connection_failure"
            finally:
                conn.close()
            return {"outcome": outcome, "status": status, "ms": round((time.perf_counter() - start) * 1000, 3)}, data

        def expect(host, route, method="GET", body=None, token=None):
            sample, data = request(host, route, method, body, token)
            if sample["outcome"] != "success":
                raise RuntimeError(f"{method} {route.split('?')[0]} failed: {sample}")
            return sample, data

        def search(size, i=1, timeout=TIMEOUT):
            return request("faq.localhost", "/ask", "POST",
                           {"project_id": "perf-" + str(size),
                            "question": f"What is policy number {i} for project size {size}?"}, timeout=timeout)

        def login():
            return expect("admin.faq.localhost", "/admin/login", "POST",
                          {"username": "admin", "password": password})[1]["access_token"]

        def health():
            deadline = time.monotonic() + 240
            while time.monotonic() < deadline:
                sample, _ = request("faq.localhost", "/healthz")
                if sample["outcome"] == "success":
                    return
                time.sleep(1)
            raise TimeoutError("HTTPS health did not recover")

        try:
            dc(["build", "app"])
            subprocess.run(["docker", "run", "--rm", "--user", f"{os.getuid()}:{os.getgid()}",
                            "--mount", f"type=bind,src={private},dst=/config", "-e", "INTELLIFAQ_TEST_PASSWORD",
                            image, "python", "-c", "import os; from pathlib import Path; from setup_admin import change; "
                            "change(Path('/config/app.env'), 'init', username='admin', password=os.environ['INTELLIFAQ_TEST_PASSWORD'])"],
                           cwd=ROOT, env=dict(env, INTELLIFAQ_TEST_PASSWORD=password), check=True)
            dc(["up", "-d", "--wait", "--wait-timeout", "180", "mongo"])
            dc(["run", "--rm", "-T", "--no-deps", "app", "python", "migrate_default_project.py", "--indexes-only"])
            dc(["run", "--rm", "-T", "--no-deps", "app", "python", "-"], input=SEED, text=True)
            dc(["up", "-d", "--wait", "--wait-timeout", "240", "proxy"])
            dc(["cp", "proxy:/data/caddy/pki/authorities/local/root.crt", str(private / "server-ca.crt")])
            public_context = ssl.create_default_context(cafile=str(private / "server-ca.crt"))
            admin_context = ssl.create_default_context(cafile=str(private / "server-ca.crt"))
            admin_context.load_cert_chain(str(private / "admin.crt"), str(private / "admin.key"))
            ids = [dc(["ps", "-q", service], stdout=subprocess.PIPE, text=True).stdout.strip()
                   for service in ("app", "mongo", "proxy")]
            report["docker_host"] = json.loads(output(["docker", "info", "--format", "{{json .}}"]))
            report["docker_host"] = {k: report["docker_host"].get(k) for k in ("OperatingSystem", "Architecture", "NCPU", "MemTotal", "CgroupVersion")}
            report["container_limits"] = {service: json.loads(output(["docker", "inspect", "--format", "{{json .HostConfig}}", cid])) for service, cid in zip(("app", "mongo", "proxy"), ids)}
            report["container_limits"] = {service: {k: config.get(k) for k in ("NanoCpus", "CpuQuota", "CpuPeriod", "CpusetCpus", "Memory")} for service, config in report["container_limits"].items()}
            report["docker"] = output(["docker", "version", "--format", "{{.Server.Version}}"])
            report["images"] = {service: output(["docker", "inspect", "--format", "{{.Image}}", cid])
                                for service, cid in zip(("app", "mongo", "proxy"), ids)}
            report["mongodb"] = output(["docker", "exec", ids[1], "mongod", "--version"]).splitlines()[0]
            report["application"] = output(["docker", "exec", ids[0], "python", "-c",
                "import platform,sys; print(platform.platform(),sys.version)"])
            report["workers"] = 1
            report["database"] = "MongoDB 8, authenticated database-scoped account, internal network, single node"
            report["resources"] = []
            stop = threading.Event()
            current = {"app": ids[0], "phase": "startup"}

            def monitor():
                while not stop.is_set():
                    try:
                        raw = output(["docker", "stats", "--no-stream", "--format", "{{json .}}",
                                      current["app"], ids[1], ids[2]])
                        report["resources"].append({"time": time.time(), "phase": current["phase"], "containers":
                                                    [json.loads(line) for line in raw.splitlines()]})
                    except (subprocess.SubprocessError, ValueError):
                        report.setdefault("resource_sample_errors", 0)
                        report["resource_sample_errors"] += 1
                    stop.wait(5)

            thread = threading.Thread(target=monitor, daemon=True)
            thread.start()
            try:
                for size in SIZES:
                    current["phase"] = f"size-{size}-burst"
                    scenario = {"faq_count": size, "bursts": []}
                    report["scenarios"].append(scenario)
                    start = time.perf_counter()
                    dc(["up", "-d", "--force-recreate", "--no-deps", "app"])
                    current["app"] = dc(["ps", "-q", "app"], stdout=subprocess.PIPE, text=True).stdout.strip()
                    health()
                    scenario["cold_start_s"] = round(time.perf_counter() - start, 3)
                    first, data = search(size, timeout=180)
                    scenario["first"] = first
                    # Cloned synthetic "policy number 1" templates have margin 0.008–0.010 < 0.06
                    # under the Stage 4.2 confidence-margin guard, so assert the exact fallback message
                    # here and verify exact published answer matching on the distinct isolation FAQ below.
                    assert first["outcome"] == "success" and data["answer"] == LOW_CONFIDENCE_MESSAGE
                    warm, data = search(size)
                    scenario["warm"] = warm
                    assert warm["outcome"] == "success" and data["answer"] == LOW_CONFIDENCE_MESSAGE
                    # Exact same question in another project must never return its answer.
                    isolation, data = request("faq.localhost", "/ask", "POST",
                                              {"project_id": "isolation", "question": "Private draft policy?"})
                    assert isolation["outcome"] == "success" and data["answer"] == "OTHER-PROJECT-SECRET"
                    draft, data = request("faq.localhost", "/ask", "POST",
                                          {"project_id": "perf-" + str(size), "question": "Private draft policy?"})
                    assert draft["outcome"] == "success" and data["answer"] not in ("DRAFT-SECRET", "OTHER-PROJECT-SECRET")
                    scenario["isolation_and_published_only"] = True
                    for level in LEVELS:
                        started = time.perf_counter()
                        with concurrent.futures.ThreadPoolExecutor(max_workers=level) as pool:
                            samples = [s for s, _ in pool.map(lambda i: search(size, i % size), range(BURST))]
                        scenario["bursts"].append({"concurrency": level, **summarize(samples, time.perf_counter() - started)})
                    # Reset the process-local window while retaining stored embeddings.
                    dc(["up", "-d", "--force-recreate", "--no-deps", "app"])
                    current["app"] = dc(["ps", "-q", "app"], stdout=subprocess.PIPE, text=True).stdout.strip()
                    health()
                    current["phase"] = f"size-{size}-sustained"
                    started = time.perf_counter()
                    deadline = started + DURATION

                    def sustained(client):
                        samples = []
                        i = client
                        while time.perf_counter() < deadline:
                            idx = i % size
                            sample, data = search(size, idx)
                            # Nearly all cloned templates fall back (margin < 0.06); the few that clear
                            # the margin guard must return their exact own answer, never another FAQ.
                            if sample["outcome"] == "success" and data["answer"] not in (
                                LOW_CONFIDENCE_MESSAGE, f"perf-{size}-answer-{idx}"
                            ):
                                raise AssertionError(f"Unexpected search answer for perf-{size} idx={idx}")
                            samples.append(sample)
                            i += 8
                            time.sleep(INTERVAL)
                        return samples

                    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                        futures = [pool.submit(sustained, i) for i in range(8)]
                        time.sleep(1)
                        token = login()
                        _, project = expect("admin.faq.localhost", "/admin/projects", "POST",
                                            {"name": "Load management check"}, token)
                        expect("admin.faq.localhost", "/admin/projects", token=token)
                        expect("admin.faq.localhost", "/admin/projects/" + project["_id"] + "/widget-settings",
                               "PUT", {"title": "Load check"}, token)
                        expect("admin.faq.localhost", "/admin/faqs?project_id=" + project["_id"], "POST",
                               {"question": "Load check?", "answer": "Yes"}, token)
                        scenario["management_during_load"] = True
                        samples = [s for future in futures for s in future.result()]
                    scenario["sustained"] = {"concurrency": 8, **summarize(samples, time.perf_counter() - started)}
                    health()
                    scenario["recovered_health"] = True
                    token = login()
                    expect("admin.faq.localhost", "/admin/projects", token=token)
                    scenario["recovered_admin"] = True
                    print("Completed size", size, "sustained counts",
                          {k: v for k, v in scenario["sustained"].items() if k != "samples"}, flush=True)
            finally:
                stop.set()
                thread.join(timeout=30)
            all_runs = [r for s in report["scenarios"] for r in [*s["bursts"], s["sustained"]]]
            if any(r["timeout"] or r["connection_failure"] or r["unexpected_http"] for r in all_runs):
                raise RuntimeError("Unexpected transport or HTTP errors; inspect report")
            summary = {k: v for k, v in report.items() if k not in ("resources", "scenarios")}
            summary["scenarios"] = []
            for scenario in report["scenarios"]:
                clean = dict(scenario)
                clean["bursts"] = [{k: v for k, v in row.items() if k != "samples"} for row in scenario["bursts"]]
                clean["sustained"] = {k: v for k, v in scenario["sustained"].items() if k != "samples"}
                summary["scenarios"].append(clean)
            summary["resource_samples"] = len(report["resources"])
            summary["resource_first"] = report["resources"][0] if report["resources"] else None
            summary["resource_last"] = report["resources"][-1] if report["resources"] else None
            def memory_bytes(text):
                import re
                match = re.fullmatch(r"([0-9.]+)([A-Za-z]+)", text.strip())
                units = {"B": 1, "KiB": 1024, "MiB": 1024**2, "GiB": 1024**3,
                         "kB": 1000, "MB": 1000**2, "GB": 1000**3}
                return float(match[1]) * units[match[2]] if match and match[2] in units else None

            summary["resource_peaks"] = {}
            for service in ("app", "mongo", "proxy"):
                rows = [(r, c) for r in report["resources"] for c in r["containers"]
                        if c["Name"].endswith("-" + service + "-1")]
                memory = [memory_bytes(c["MemUsage"].split("/")[0]) for _, c in rows]
                memory = [m for m in memory if m is not None]
                summary["resource_peaks"][service] = {
                    "cpu_percent": max((float(c["CPUPerc"].strip("%")) for _, c in rows), default=None),
                    "memory_bytes": max(memory, default=None),
                    "first_memory": rows[0][1]["MemUsage"] if rows else None,
                    "last_memory": rows[-1][1]["MemUsage"] if rows else None}
            summary.pop("resource_first")
            summary.pop("resource_last")
            print("STAGING_PERFORMANCE_REPORT=" + json.dumps(summary), flush=True)
        finally:
            OUTPUT.write_text(json.dumps(report, indent=2) + "\n")
            subprocess.run(compose + ["down", "--volumes", "--remove-orphans"], cwd=ROOT, env=env, check=False)
            subprocess.run(["docker", "image", "rm", image], check=False)


if __name__ == "__main__":
    main()
