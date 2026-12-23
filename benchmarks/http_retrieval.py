"""HTTP benchmark using isolated Docker containers and synthetic MongoDB data."""
import concurrent.futures
import json
import os
import platform
import secrets
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

SIZES = (10, 100, 1000)
LEVELS = (1, 2, 8)
REQUESTS = 12
TIMEOUT = 180
PREFIX = "intellifaq-bench-" + uuid.uuid4().hex[:12]
NETWORK = PREFIX + "-net"
MONGO = PREFIX + "-mongo"
APP = PREFIX + "-app"
IMAGE = os.environ.get("INTELLIFAQ_BENCH_IMAGE", "intellifaq:benchmark")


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
    raise TimeoutError("Benchmark service did not become ready")


def http(url, payload=None):
    start = time.perf_counter()
    req = urllib.request.Request(url, data=json.dumps(payload).encode() if payload else None,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as response:
            response.read()
            status = response.status
    except urllib.error.HTTPError as exc:
        status = exc.code
        exc.close()
    except (OSError, TimeoutError):
        status = 0
    return status, (time.perf_counter() - start) * 1000


def percentile(values, fraction):
    if not values:
        return None
    import math
    return round(sorted(values)[max(0, math.ceil(len(values) * fraction) - 1)], 2)


def summarize(results, elapsed):
    ok = [ms for status, ms in results if status == 200]
    rejected = sum(status == 429 for status, _ in results)
    errors = len(results) - len(ok) - rejected
    return {"requests": len(results), "success": len(ok), "http_429": rejected, "errors": errors,
            "error_rate": round(errors / len(results), 4),
            "success_p50_ms": percentile(ok, .5), "success_p95_ms": percentile(ok, .95),
            "rejected_p50_ms": percentile([ms for status, ms in results if status == 429], .5),
            "elapsed_s": round(elapsed, 3), "success_rps": round(len(ok) / elapsed, 3)}


def memory():
    try:
        values = docker("exec", APP, "sh", "-c",
                        "cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.peak", timeout=10).split()
        return [int(x) for x in values]
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def main():
    report = {"commit": os.environ.get("BENCH_COMMIT", "unknown"),
              "host": {"platform": platform.platform(), "machine": platform.machine(),
                       "logical_cpus": os.cpu_count(), "python": sys.version,
                       "cpuinfo": next((l.split(":", 1)[1].strip() for l in
                           Path("/proc/cpuinfo").read_text().splitlines() if l.startswith("model name")), "unknown")
                       if Path("/proc/cpuinfo").exists() else "unknown",
                       "meminfo": Path("/proc/meminfo").read_text().splitlines()[0]
                       if Path("/proc/meminfo").exists() else "unknown"},
              "method": {"sizes": SIZES, "concurrency": LEVELS, "requests_per_level": REQUESTS,
                         "percentiles": "nearest rank, successful HTTP 200 only",
                         "limiter": "60/minute and 2 active per process",
                         "memory": "cgroup v2 app memory.current and memory.peak in bytes",
                         "threads": "OMP_NUM_THREADS=2, MKL_NUM_THREADS=2",
                         "load": "12 sequential or concurrent requests per level, rotating synthetic questions; fresh process per size",
                         "data": "synthetic published FAQs, no operator database"},
              "scenarios": []}
    if platform.machine() not in ("x86_64", "AMD64"):
        raise SystemExit("Run this benchmark on native Linux AMD64")
    if platform.system() != "Linux":
        raise SystemExit("Run this benchmark on native Linux AMD64")
    password = secrets.token_urlsafe(32)
    secret = secrets.token_hex(32)
    password_hash = docker("run", "--rm", "-e", "BENCH_PASSWORD", IMAGE, "python", "-c",
                           "import os; from passlib.hash import pbkdf2_sha256; print(pbkdf2_sha256.hash(os.environ['BENCH_PASSWORD']))",
                           env={**os.environ, "BENCH_PASSWORD": password})
    env = {**os.environ, "ADMIN_USERNAME": "benchmark", "ADMIN_PASSWORD_HASH": password_hash,
           "JWT_SECRET_KEY": secret, "MONGODB_URI": "mongodb://"+MONGO+":27017/benchmark",
           "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2"}
    try:
        docker("network", "create", NETWORK)
        docker("run", "-d", "--name", MONGO, "--network", NETWORK, "mongo:8.0")
        wait_for(lambda: docker("exec", MONGO, "mongosh", "--quiet", "--eval",
                                "db.adminCommand({ping:1}).ok", timeout=10) == "1")
        report["mongodb"] = docker("exec", MONGO, "mongosh", "--quiet", "--eval", "db.version()")
        report["cpu_quota"] = Path("/sys/fs/cgroup/cpu.max").read_text().strip() if Path("/sys/fs/cgroup/cpu.max").exists() else "unknown"
        report["memory_limit"] = Path("/sys/fs/cgroup/memory.max").read_text().strip() if Path("/sys/fs/cgroup/memory.max").exists() else "unknown"
        report["docker"] = docker("version", "--format", "{{.Server.Version}}")
        report["mongo_image_id"] = docker("inspect", MONGO, "--format", "{{.Image}}")
        report["image_id"] = docker("image", "inspect", IMAGE, "--format", "{{.Id}}")
        seed = """
        const d = db.getSiblingDB('benchmark');
        d.faqs.createIndex({project_id:1,published:1});
        for (const size of [10,100,1000]) {
          const project = 'size-' + size;
          d.projects.insertOne({_id:project,name:project});
          d.faqs.insertMany(Array.from({length:size}, (_,i) => ({
            project_id:project, question:'What is policy number '+i+' for project size '+size+'?',
            answer:'Synthetic policy answer '+i, published:true
          })));
        }
        """
        docker("exec", MONGO, "mongosh", "--quiet", "--eval", seed)
        for size in SIZES:
            start = time.perf_counter()
            docker("run", "-d", "--name", APP, "--network", NETWORK, "-p", "127.0.0.1::8000",
                   "-e", "MONGODB_URI", "-e", "ADMIN_USERNAME", "-e", "ADMIN_PASSWORD_HASH",
                   "-e", "JWT_SECRET_KEY", "-e", "OMP_NUM_THREADS", "-e", "MKL_NUM_THREADS", IMAGE, env=env)
            port = docker("port", APP, "8000/tcp").rsplit(":", 1)[1]
            base = "http://127.0.0.1:" + port
            wait_for(lambda: http(base + "/healthz")[0] == 200)
            cold_start = round(time.perf_counter() - start, 3)
            samples = []
            stop = threading.Event()

            def sample():
                while not stop.is_set():
                    value = memory()
                    if value:
                        samples.append(value)
                    stop.wait(1)

            monitor = threading.Thread(target=sample, daemon=True)
            monitor.start()
            try:
                payload = {"project_id": "size-" + str(size),
                           "question": "What is policy number 1 for project size " + str(size) + "?"}
                first = http(base + "/ask", payload)
                cached = http(base + "/ask", payload)
                traffic = []
                for level in LEVELS:
                    started = time.perf_counter()
                    with concurrent.futures.ThreadPoolExecutor(max_workers=level) as pool:
                        results = list(pool.map(lambda i: http(base + "/ask", {**payload,
                            "question": "What is policy number " + str(i % size) + " for project size " + str(size) + "?"}), range(REQUESTS)))
                    traffic.append({"concurrency": level, **summarize(results, time.perf_counter() - started)})
                db_timing = docker("exec", APP, "python", "-c", """
import json, time
from database import db
p = 'size-' + __import__('sys').argv[1]
times = []
for _ in range(20):
    start = time.perf_counter()
    list(db.faqs.find({'project_id': p, 'published': True}, {'question':1,'answer':1,'embedding':1}))
    times.append((time.perf_counter()-start)*1000)
print(json.dumps({'mean_ms':round(sum(times)/len(times),2), 'max_ms':round(max(times),2)}))
""", str(size))
                versions = json.loads(docker("exec", APP, "python", "-c",
                    "import sys,json,importlib.metadata as m; print(json.dumps({'python':sys.version,'torch':m.version('torch'),'pymongo':m.version('pymongo'),'sentence-transformers':m.version('sentence-transformers')}))"))
            finally:
                stop.set()
                monitor.join(timeout=15)
            last = memory()
            if last:
                samples.append(last)
            report["scenarios"].append({"faq_count": size, "cold_start_s": cold_start,
                "first_search": {"status": first[0], "ms": round(first[1], 2)},
                "cached_search": {"status": cached[0], "ms": round(cached[1], 2)},
                "traffic": traffic, "db_materialized_query": json.loads(db_timing),
                "peak_memory_bytes": max((x[1] for x in samples), default=None),
                "steady_memory_bytes": samples[-1][0] if samples else None,
                "versions": versions})
            docker("rm", "-f", APP)
        print("BENCHMARK_RESULT=" + json.dumps(report, sort_keys=True), flush=True)
        Path("benchmark-results.json").write_text(json.dumps(report, indent=2) + "\n")
        if any(s["first_search"]["status"] != 200 or s["cached_search"]["status"] != 200 or
               any(t["errors"] for t in s["traffic"]) for s in report["scenarios"]):
            raise SystemExit("Unexpected HTTP errors in benchmark")
    finally:
        for name in (APP, MONGO):
            subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=30)
        subprocess.run(["docker", "network", "rm", NETWORK], capture_output=True, timeout=30)


if __name__ == "__main__":
    main()
