# Retrieval performance benchmark

## Method

Run on native Linux AMD64 with Docker and Python 3.11 or newer:

```sh
docker build --platform linux/amd64 -t smartfaq:benchmark .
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
