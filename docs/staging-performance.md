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

[CI run 50487469262](https://github.com/HariN999/Smart-FAQ/actions/runs/50487469262)
measured merge commit `4142beea461560c2034ff1410d1690642c87c346` for PR head
`d627624421403d70a0949176d951ea6ac2298163`. The [raw JSON artifact](https://github.com/HariN999/Smart-FAQ/actions/runs/50487469262/artifacts/17310065517)
contains individual request and resource samples and expires after 30 days.
The summary below remains available in the repository.

The shared Ubuntu 24.04.5 LTS AMD64 runner reported 4 logical CPUs
(AMD EPYC 9V74) and 16,367,504 kB RAM. Docker 28.0.4 used cgroup v2.
No explicit CPU or memory limits were set on the three containers.
Host cgroup quota and memory limits were unavailable. The application ran
Python 3.11.18 with one worker and two CPU threads. MongoDB 8.0.40 ran as
a single authenticated node on the internal network. Image IDs and
container configuration are recorded in the artifact.

### Startup and retrieval

| Published FAQs | Cold start (s) | First search (ms) | Warm search (ms) |
|---:|---:|---:|---:|
| 10 | 6.862 | 83.861 | 54.695 |
| 100 | 6.916 | 250.736 | 59.365 |
| 1000 | 6.765 | 2079.387 | 118.746 |

### Bursts

Each row contains 12 requests. All timeouts, connection failures and
unexpected HTTP errors were zero. Successful latency excludes 429s.
The process-local window is shared across the bursts for each size.

| FAQs | Clients | 200 | 429 | p50 ms | p95 ms | Success req/s |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1 | 12 | 0 | 53.94 | 55.2 | 18.434 |
| 10 | 2 | 12 | 0 | 61.58 | 63.13 | 32.414 |
| 10 | 4 | 7 | 5 | 65.15 | 67.61 | 38.312 |
| 10 | 8 | 4 | 8 | 63.59 | 71.4 | 34.208 |
| 100 | 1 | 12 | 0 | 58.66 | 59.87 | 17.03 |
| 100 | 2 | 12 | 0 | 71.75 | 74.69 | 27.679 |
| 100 | 4 | 6 | 6 | 76.45 | 78.23 | 29.364 |
| 100 | 8 | 4 | 8 | 73.61 | 81.58 | 28.945 |
| 1000 | 1 | 12 | 0 | 108.3 | 128.49 | 8.975 |
| 1000 | 2 | 12 | 0 | 164.75 | 184.25 | 11.91 |
| 1000 | 4 | 4 | 8 | 160.1 | 177.18 | 12.839 |
| 1000 | 8 | 2 | 10 | 172.66 | 173.87 | 11.44 |

### Sustained traffic

Each size ran eight clients for approximately 65 seconds. All timeouts,
connection failures and unexpected HTTP errors were zero. Successful
latency excludes 429s. Observed success throughput includes the full
elapsed interval. The initially empty rate window can admit a second
burst near the end of this short test.

| FAQs | Requests | 200 | 429 | p50 ms | p95 ms | p99 ms | Success req/s |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1758 | 120 | 1638 | 63.04 | 73.48 | 77.77 | 1.84 |
| 100 | 1756 | 105 | 1651 | 71.68 | 81.71 | 99.53 | 1.608 |
| 1000 | 1715 | 111 | 1604 | 164.42 | 203.91 | 369.43 | 1.7 |

All three sizes passed management during load, health and administrator
checks after load, project isolation and published-only retrieval checks.

### Resource observations

32 Docker samples were collected, with 1 sampling
error. Peaks are sampled values, not continuous maxima. The app was recreated
between scenarios, so first and last memory values cannot establish a leak.

| Container | Peak CPU | Peak memory MiB | First memory | Last memory |
|---|---:|---:|---:|---:|
| app | 133.24% | 487.0 | 364.7MiB | 487MiB |
| mongo | 56.8% | 122.1 | 101.3MiB | 120.7MiB |
| proxy | 5.02% | 18.0 | 12.7MiB | 17.48MiB |

The application reached 133.24% CPU, meaning more than one core was used.
Memory rose across the overall sequence, which included different corpus sizes
and process recreations. Inspect the raw time series and run longer fixed-size
tests before drawing conclusions about steady-state growth.

## Interpretation and deployment sizing

For an initial controlled pilot, estimate 2 CPU cores and 4 GiB RAM for the
combined app, MongoDB and proxy, with one worker and two CPU threads.
This is a planning estimate, unverified under a 2-core or 4-GiB limit.
The measured runner had 4 logical CPUs and approximately 15.6 GiB RAM.
Validate on the intended host. The model and
full-project materialization consume memory and CPU as the collection grows.
Additional workers duplicate model memory and multiply the process-local
rate budget. Reserve memory for MongoDB, the proxy and the operating system.
Measure startup headroom and the real corpus before choosing a host.

The [Phase 7 benchmark](retrieval-performance.md) used direct HTTP, an
unauthenticated disposable database and short bursts at concurrency 1, 2 and
8. The current test includes HTTPS, mTLS management, authenticated MongoDB,
concurrency 4 and a sustained rate window. Hardware, runtime and measurement
methods differ, so results are not directly equivalent. Phase 7 reported
2,022 ms for first search and 393 ms warm concurrency-2 p95 at 1,000 FAQs.
This run observed 2,079 ms and 184 ms respectively. These values do not
establish a performance improvement.

The shared runner, synthetic corpus, short duration and single-node database
limit conclusions. Long-running memory behavior, production traffic mixes,
network conditions, replica behavior and production capacity remain unverified.
No capacity guarantee follows from these measurements.
