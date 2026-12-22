# Retrieval performance benchmark

## Method

Run on native Linux AMD64 with Docker and Python 3.11 or newer:

```sh
docker build --platform linux/amd64 -t intellifaq:benchmark .
BENCH_COMMIT="$(git rev-parse HEAD)" python3 benchmarks/http_retrieval.py
```

The script creates uniquely named containers and a private Docker network.
It starts a disposable MongoDB 8.0 instance, creates the production FAQ index
and seeds synthetic published FAQs in projects of 10, 100 and 1,000 entries.
It removes only its own containers and network on exit. It never connects to
an operator database. The application image contains the pinned offline model.
No image is pushed.

Each size starts a fresh application process. Cold start measures container
launch to successful health response, including model loading and database
ping. The first HTTP search generates and stores FAQ embeddings. The next
search uses the cache. Twelve requests at each concurrency level (1, 2 and 8)
rotate through synthetic questions. Each scenario starts a fresh process and
therefore a fresh limiter budget. Successful latency uses nearest-rank p50
and p95. HTTP 429 responses are counted separately from errors and successful
throughput uses wall-clock time. The benchmark uses two PyTorch CPU threads.
The script also times 20 materialized MongoDB queries inside the container.

Memory samples use the application cgroup v2 current and peak counters.
Peak includes startup; the steady value is the final sampled current value.
Sampling and Docker exec add overhead. MongoDB memory and host cache are
outside the reported application memory. Hardware and package versions,
image IDs, commit, methodology and measurements are written to
`benchmark-results.json`. The CI artifact retains the raw report for 30 days.

## Interpretation

The public limiter admits 60 searches per minute and two simultaneous
retrievals per application process. A capacity rejection can occur before
the minute budget is exhausted. The benchmark is a short burst with a small
sample, and does not establish sustained capacity. Results depend on CPU
quota, storage, model thread settings and shared runner contention. The
synthetic questions and single-node local MongoDB do not represent every
production corpus or network. Repeat on the intended deployment hardware
with representative non-sensitive data before committing to a capacity SLA.

## Measured CI run

[Retrieval benchmark run](https://github.com/HariN999/intellifaq/actions/runs/50279244821)
ran the PR merge commit `64ee9a50c4496789d04b006d48f16a116f3965e4` (application head
`7fac559`). The raw JSON is available in the run artifact.
The shared Ubuntu AMD64 runner reported 4 logical CPUs, AMD EPYC 9V74,
16,367,500 kB RAM, Docker 28.0.4, MongoDB 8.0.40, Python 3.11.18
in the application and PyTorch 2.15.0+cpu. The runner did not expose CPU
quota or memory limit. Host Python was 3.12.3.

| FAQs | Cold start (s) | First search (ms) | Cached search (ms) | Peak app MiB | Steady app MiB | Mean DB query (ms) |
|---|---:|---:|---:|---:|---:|---:|
| 10 | 4.758 | 54.83 | 14.34 | 403.0 | 377.2 | 0.58 |
| 100 | 4.7 | 255.15 | 17.57 | 416.7 | 392.4 | 1.88 |
| 1000 | 4.704 | 2022.14 | 73.76 | 465.5 | 423.7 | 20.09 |

| FAQs | Concurrency | 200 | 429 | Errors | p50 ms | p95 ms | Success req/s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1 | 12 | 0 | 0 | 12.15 | 12.68 | 80.873 |
| 10 | 2 | 12 | 0 | 0 | 19.61 | 26.94 | 94.261 |
| 10 | 8 | 2 | 10 | 0 | 32.27 | 32.67 | 59.816 |
| 100 | 1 | 12 | 0 | 0 | 16.53 | 16.88 | 60.094 |
| 100 | 2 | 12 | 0 | 0 | 31.69 | 43.57 | 61.453 |
| 100 | 8 | 3 | 9 | 0 | 47.5 | 50.29 | 47.884 |
| 1000 | 1 | 12 | 0 | 0 | 65.2 | 83.41 | 14.91 |
| 1000 | 2 | 12 | 0 | 0 | 125.56 | 393.22 | 11.245 |
| 1000 | 8 | 2 | 10 | 0 | 133.02 | 136.16 | 14.572 |

All non-429 requests succeeded. At concurrency 8, 9–10 of 12 requests were
rejected per burst. Successful latency excludes those responses. The test
never exhausted the 60/minute window, so it measures the concurrency cap
rather than sustained rate-window behavior.

## Deployment guidance

Start with one worker and the measured two CPU threads. The measured
application peak was approximately 466 MiB at 1,000 FAQs. Reserve additional
headroom for model loading, the operating system and MongoDB, and measure
on the target host. This is an observed peak, not a memory guarantee.
At 1,000 FAQs the first search took about 2 seconds. Materializing the
MongoDB result averaged 20 ms, and the warm concurrency-2 p95 was 393 ms.
These measurements suggest investigating CPU inference and full-project
materialization if larger collections or latency targets require it.
No performance refactor is included. More workers multiply process-local
budgets and model memory. Test sustained traffic and the intended corpus
before promising capacity or scaling beyond one worker.
