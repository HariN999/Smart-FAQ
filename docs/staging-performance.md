# Staging performance and resource validation

## Scope and method

Run on native Linux AMD64 with Docker Compose 2.30+, Python 3 and OpenSSL:

```sh
BENCH_COMMIT="$(git rev-parse HEAD)" python3 benchmarks/staging_performance.py
```

The benchmark extends the Phase 7 percentile helper and uses the existing
HTTPS staging architecture. It builds the packaged application locally,
generates private credentials and certificates, and creates a uniquely named
Compose project with authenticated, single-node MongoDB. Only the proxy binds
to loopback. TLS verification, administrator mTLS and JWT remain enabled.
Only the benchmark's own disposable resources are removed on exit. No
external hosting or operator database is used.

The benchmark seeds 10, 100 and 1,000 published synthetic FAQs per project,
with a draft and an independent project for boundary checks. Each size starts
with a recreated application. Cold start measures recreation through verified
HTTPS health, including Compose and proxy overhead. The first search generates
and persists embeddings. The next search uses the cache. Each concurrency
level (1, 2, 4, 8) sends 12 requests. The process is then recreated with cached
embeddings and eight clients run for 65 seconds with a 250 ms pause per client.
This resets the process-local rate window before sustained traffic. During
traffic the test logs in and creates a project, widget settings and a draft.
After traffic it checks health and administrator access. It also checks
project isolation and published-only retrieval.

The application uses one Uvicorn worker and two PyTorch CPU threads for the
benchmark. The limiter admits at most 60 searches per minute and two
simultaneous searches per process. A 429 is an intentional rejection and
reduces usable throughput. Latency percentiles use nearest rank on successful
responses only. p99 is reported only with at least 100 successes. Short burst
percentiles are descriptive and have limited precision. Timeouts, connection
failures and unexpected HTTP responses are counted separately.

The JSON report records individual request timings, sampled Docker CPU and
memory every five seconds, image IDs, host details, container limits and
configuration. Sampling can miss transient peaks. Docker CPU percentages can
exceed 100% across cores. Docker memory accounting differs from process RSS.
The workflow uploads the raw JSON as an artifact for 30 days.

## Observed results

Pending the first CI measurement.

## Interpretation and deployment sizing

Start with a single worker and validate on the intended host. The model and
full-project materialization consume memory and CPU as the collection grows.
Additional workers duplicate model memory and multiply the process-local
rate budget. Reserve memory for MongoDB, the proxy and the operating system.
Measure startup headroom and the real corpus before choosing a host.

The [Phase 7 benchmark](retrieval-performance.md) used direct HTTP, an
unauthenticated disposable database and short bursts at concurrency 1, 2 and
8. The current test includes HTTPS, mTLS management, authenticated MongoDB,
concurrency 4 and a sustained rate window. Hardware, runtime and measurement
methods differ, so results are not directly equivalent.

The shared runner, synthetic corpus, short duration and single-node database
limit conclusions. Long-running memory behavior, production traffic mixes,
network conditions, replica behavior and production capacity remain unverified.
No capacity guarantee follows from these measurements.
