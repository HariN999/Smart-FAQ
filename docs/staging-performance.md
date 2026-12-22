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

## Observed results — final run

[CI run 50488198685](https://github.com/HariN999/intellifaq/actions/runs/50488198685)
tested merge commit `6f44890290e60290ee8170f42af9016281233790` for PR head
`75683200975212d66ebad1544dd17af473d16531` (the measurement precedes this
documentation correction). The [raw JSON artifact](https://github.com/HariN999/intellifaq/actions/runs/50488198685/artifacts/17309537911)
contains request timings, resource samples, image IDs and configuration.
Artifacts expire after 30 days.

**Under sustained eight-client traffic, 93–95% of requests received HTTP 429.**
These are intentional rate-limit rejections and substantially reduce usable
throughput. Timeouts, connection failures and unexpected HTTP errors were
all zero. Zero unexpected errors does not imply all requests succeeded.

The shared Ubuntu 24.04.5 LTS AMD64 runner reported 4 logical CPUs
(Intel Xeon 6975P-C) and 16,078,392 kB RAM. Docker 28.0.4 used cgroup v2.
No explicit CPU or memory limits were set on the containers. Host cgroup
quota and memory limits were unavailable. The application ran Python
3.11.18 with one worker and two CPU threads. MongoDB 8.0.40 ran as a single
authenticated node on the internal network.

### Startup and retrieval

| Published FAQs | Cold start (s) | First search (ms) | Warm search (ms) |
|---:|---:|---:|---:|
| 10 | 5.475 | 72.727 | 52.972 |
| 100 | 5.515 | 193.738 | 55.347 |
| 1000 | 5.329 | 1336.904 | 93.617 |

### Bursts

Each row contains 12 requests. Successful latency excludes 429s. The
process-local window is shared across bursts for each size. p99 is omitted
for these small samples.

| FAQs | Clients | 200 | 429 | p50 ms | p95 ms | Success req/s |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1 | 12 | 0 | 52.63 | 54.37 | 18.849 |
| 10 | 2 | 12 | 0 | 58.8 | 67.75 | 33.534 |
| 10 | 4 | 6 | 6 | 60.74 | 64.95 | 34.893 |
| 10 | 8 | 4 | 8 | 65.47 | 70.11 | 33.758 |
| 100 | 1 | 12 | 0 | 57.72 | 68.08 | 16.75 |
| 100 | 2 | 12 | 0 | 64.63 | 68.27 | 30.727 |
| 100 | 4 | 6 | 6 | 67 | 70.34 | 32.323 |
| 100 | 8 | 5 | 7 | 66.21 | 73.75 | 39.361 |
| 1000 | 1 | 12 | 0 | 88.62 | 98.48 | 11.133 |
| 1000 | 2 | 12 | 0 | 120.87 | 238.38 | 12.972 |
| 1000 | 4 | 5 | 7 | 139.04 | 144.07 | 17.323 |
| 1000 | 8 | 2 | 10 | 144.35 | 144.5 | 13.77 |

### Sustained traffic

Each size ran eight clients for approximately 65 seconds. Successful
latency excludes 429s. Throughput includes the full elapsed interval.
The initially empty rate window can admit a second burst near the end of
this short test. p99 requires at least 100 successes.

| FAQs | Requests | 200 | 429 | 429 rate | p50 ms | p95 ms | p99 ms | Success req/s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1760 | 94 | 1666 | 94.7% | 64.31 | 70.09 | n/a | 1.441 |
| 100 | 1758 | 120 | 1638 | 93.2% | 66.5 | 74.15 | 83.93 | 1.84 |
| 1000 | 1738 | 107 | 1631 | 93.8% | 132.94 | 162.43 | 264.06 | 1.639 |

All three sizes passed management during load, health and administrator
checks after load, project isolation and published-only retrieval checks.

### Resource observations

31 Docker samples were collected, with 2 sampling errors. Peaks are
sampled values and can miss transient maxima. CPU percentages can exceed
100% across cores. The initial app reading was 0B / 0B and is not a usable
memory baseline. App recreation and changing corpus sizes prevent a
steady-state memory leak conclusion.

| Container | Peak CPU | Peak sampled memory (MiB) | Last memory |
|---|---:|---:|---:|
| app | 110.15% | 439.1 | 439.1MiB |
| mongo | 44.17% | 249.3 | 121.6MiB |
| proxy | 2.92% | 17.7 | 17.36MiB |

## Earlier run comparison

[CI run 50487469262](https://github.com/HariN999/intellifaq/actions/runs/50487469262)
tested merge commit `4142beea461560c2034ff1410d1690642c87c346` on a shared AMD EPYC 9V74 runner
with 4 logical CPUs and 16,367,504 kB RAM. Its
[raw artifact](https://github.com/HariN999/intellifaq/actions/runs/50487469262/artifacts/17310065517)
contains the earlier samples.

| FAQs | Earlier cold s | First ms | Warm ms | Sustained 429 rate |
|---:|---:|---:|---:|---:|
| 10 | 6.862 | 83.861 | 54.695 | 93.2% |
| 100 | 6.916 | 250.736 | 59.365 | 94.0% |
| 1000 | 6.765 | 2079.387 | 118.746 | 93.5% |

Earlier sampled peak CPU and memory were app 133.24% / 487.0 MiB,
MongoDB 56.8% / 122.1 MiB and proxy 5.02% / 18.0 MiB.
The runs used different shared GitHub runner hardware and may have had
different contention. They cannot establish a performance improvement or
regression.

## Interpretation and deployment sizing

**2 vCPU / 4 GiB RAM is an unverified planning estimate** for a controlled
pilot with one worker and two CPU threads across the app, MongoDB and proxy.
Neither run measured a host constrained to 2 cores and 4 GiB. Validate
startup headroom and the intended corpus on the target host before sizing.
Additional workers duplicate model memory and multiply the process-local
rate budget. Reserve memory for MongoDB, the proxy and the operating system.

The [Phase 7 benchmark](retrieval-performance.md) used direct HTTP, an
unauthenticated disposable database and short bursts at concurrency 1, 2 and
8. This test includes HTTPS, mTLS management, authenticated MongoDB,
concurrency 4 and a sustained rate window. Hardware, runtime and measurement
methods differ, so results are not directly equivalent.

The shared runner, synthetic corpus, short duration and single-node database
limit conclusions. Long-running memory behavior, production traffic mixes,
network conditions, replica behavior and production capacity remain unverified.
No capacity guarantee follows from these measurements.
