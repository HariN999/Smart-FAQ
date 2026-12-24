# Stage 4.1 — Controlled Semantic Retrieval Improvement Experiments

Authoritative report for controlled offline retrieval experiments (Experiments A–E).
**No production retrieval behavior, ranking algorithm, database schema, or `LOW_CONFIDENCE_THRESHOLD` was modified in this branch.**

- **Baseline `main`:** `5528ca0c2b9fe101b84495a88867da9aa7129b95` (tree `be3fa891bf3cb53446745c15561c37d48c92dcf4`; PR `#170` candidate `d014245a78b56df355490dd18eefb8e69a41e5aa`)
- **Pinned architecture:** `sentence-transformers/all-MiniLM-L6-v2@1110a243fdf4706b3f48f1d95db1a4f5529b4d41`, `384`-dim, local CPU inference, cosine similarity, 3-decimal rounding, `LOW_CONFIDENCE_THRESHOLD = 0.4`
- **Dev dataset (208 English queries):** [`backend/tests/retrieval_eval_dataset.json`](../backend/tests/retrieval_eval_dataset.json) (`sha256: 5d8fc51fbac14316...`)
- **Frozen fresh evaluation dataset (132 English queries):** [`backend/tests/retrieval_eval_fresh_v2.json`](../backend/tests/retrieval_eval_fresh_v2.json) (`sha256: dc031ac06c315e5ce1895d0c05bb325bd04894ef1b37efa8e6ea86b40d345a7e`)
- **Experiment runner:** [`backend/experiment_retrieval_stage41.py`](../backend/experiment_retrieval_stage41.py)
- **Artifacts:** [`benchmarks/stage41_dev_experiments.json`](../benchmarks/stage41_dev_experiments.json) and [`benchmarks/stage41_fresh_eval_results.json`](../benchmarks/stage41_fresh_eval_results.json)

## 1. Contamination Controls

1. Stage 4's `208` English queries (whose held-out split had already been inspected) were treated strictly as development and diagnostic evidence.
2. A completely new dataset (`retrieval_eval_fresh_v2.json`, `132` English queries: `77` answerable, `55` unanswerable) was authored across **6 new projects** with zero domain overlap:
   - `cedar_clinic` (dental clinic, 10 pub / 2 draft / 32 queries)
   - `metro_transit` (public transit, 10 pub / 2 draft / 32 queries)
   - `harborview_bank` (credit union, 10 pub / 2 draft / 32 queries)
   - `pinecrest_hoa` (residential HOA, 8 pub / 2 draft / 26 queries)
   - `single_faq_site` (edge case: 1 pub FAQ / 0 draft / 4 queries)
   - `blank_clinic` (edge case: 0 pub / 1 draft / 6 queries)
3. The SHA-256 hash of `retrieval_eval_fresh_v2.json` was recorded **before** running any evaluation on it.
4. Exactly **one** candidate configuration was selected on dev and frozen prior to the single blind pass on `retrieval_eval_fresh_v2.json` (no post-test retuning).
5. **Limitation:** Both datasets were authored by the same engineer/agent session (no independent human annotator was available). The dataset, runner, and results were committed together in one commit (`ba157e4`), so git history alone cannot prove chronology prior to commit. The dev sweep evaluated **`191` candidate configurations** on `n=208` queries (moderate selection-optimism risk, partially mitigated by blind fresh evaluation).

## 2. Development Experiments (Stage 4, `n=208` English queries)

`Q+A` token lengths: `qa_max_tokens = 43` (dev) and `51` (fresh), vs MiniLM `max_seq_length = 256` (`0` truncated FAQs).

| Experiment | Best representative config | Cor | iAns | faUn | cFB | uFB | Prec | Rec | Acc | Cov | FAR | ErrR |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **A (Baseline)** | `Q-only`, `t=0.400` | 106 | 5 | 19 | 53 | 25 | 81.5% | 77.9% | 76.4% | 62.5% | 26.4% | 11.5% |
| **A (Best thr ≥90% P)** | `Q-only`, `t=0.525` | 78 | 2 | 5 | 67 | 56 | 91.8% | 57.4% | 69.7% | 40.9% | 6.9% | 3.4% |
| **B (Q-only + margin)** | `Q-only`, `t=0.425, m=0.08` | 88 | 1 | 8 | 64 | 47 | 90.7% | 64.7% | 73.1% | 46.6% | 11.1% | 4.3% |
| **C1 (Q+A combined)** | `Q+A`, `t=0.450` | 101 | 2 | 6 | 66 | 33 | 92.7% | 74.3% | 80.3% | 52.4% | 8.3% | 3.8% |
| **C2 (Q/A fused)** | `w_q=0.6`, `t=0.450` | 100 | 0 | 6 | 66 | 36 | 94.3% | 73.5% | 79.8% | 51.0% | 8.3% | 2.9% |
| **D (Lexical + Q-only)** | `D3_jacc`, `a=0.75, t=0.400` | 83 | 2 | 7 | 65 | 51 | 90.2% | 61.0% | 71.2% | 44.2% | 9.7% | 4.3% |
| **E1 (Char TF-IDF + Q+A)** | `a=0.80, t=0.425, m=0.00` | 98 | 1 | 4 | 68 | 37 | 95.2% | 72.1% | 79.8% | 49.5% | 5.6% | 2.4% |
| **E3 (Frozen candidate)** | **`Q+A`, `t=0.425, m=0.06`** | **104** | **1** | **4** | **68** | **31** | **95.4%** | **76.5%** | **82.7%** | **52.4%** | **5.6%** | **2.4%** |

*(All `dev` candidates and metrics are saved in `benchmarks/stage41_dev_experiments.json`.)*

### Frozen candidate specification

```json
{ "name": "E3_qaComb_t0.425_m0.06", "group": "E", "kind": "sem_qa", "min_sim": 0.425, "min_margin": 0.06 }
```

- Embed `f"{question} {answer}"` into a single `384`-dim vector using the existing pinned MiniLM model.
- Rank published same-project FAQs deterministically by `(-round(score, 3), faq_id)`.
- Accept top-1 FAQ iff `top_score >= 0.425` AND (`len(published_faqs) == 1` OR `top_score - second_score >= 0.06`).
- Zero extra dependencies, zero extra vectors per FAQ, zero lexical scoring overhead.

## 3. Single-Pass Fresh Independent Evaluation (`n=132`)

SHA-256 verified: `dc031ac06c315e5ce1895d0c05bb325bd04894ef1b37efa8e6ea86b40d345a7e`.

| Metric | Target | Baseline (`Q-only`, `0.400`) | Threshold-only ref (`0.500`) | **Frozen Candidate (`Q+A`, `t=0.425, m=0.06`)** | Delta vs Baseline |
| --- | :---: | ---: | ---: | ---: | ---: |
| Correct answers | — | 70 | 60 | **72** | **+2** |
| Wrong answerable (`iAns`) | — | 0 | 0 | **0** | 0 |
| False accepts (`faUn`) | — | 18 | 6 | **7** | **-11 (-61%)** |
| Correct fallbacks | — | 37 | 49 | **48** | **+11** |
| Unnecessary fallbacks | — | 7 | 17 | **5** | **-2** |
| Answer precision | ≥ 90% | 79.6% | 90.9% | **91.1%** ✅ | **+11.6 pp** |
| Answerable recall | ≥ 70% | 90.9% | 77.9% | **93.5%** ✅ | **+2.6 pp** |
| Overall decision accuracy | — | 81.1% | 82.6% | **90.9%** | **+9.8 pp** |
| Answer coverage | — | 66.7% | 50.0% | **59.9%** | -6.8 pp |
| False accept rate (FAR) | — | 32.7% | 10.9% | **12.7%** | **-20.0 pp** |
| Incorrect-answer rate (all) | < 5% | 13.6% | 4.6% | **5.3%** (7/132) ⚠️ | **-8.3 pp** |
| Cross-project / draft leaks | 0 | 0 / 0 | 0 / 0 | **0 / 0** ✅ | — |

**Wins vs regressions:** **`14` wins, `1` regression (`CD-03` `"book dentl cleening"`, `0.457 → 0.417`).**

### Per-project comparison (baseline → frozen candidate)

| Project | Baseline Acc / Prec / Rec / ErrR | Candidate Acc / Prec / Rec / ErrR |
| --- | --- | --- |
| `cedar_clinic` | 81.3% / 81.8% / 90.0% / 12.5% | **87.5% / 90.0% / 90.0% / 6.3%** |
| `harborview_bank` | 75.0% / 73.1% / 95.0% / 21.9% | **93.8% / 95.0% / 95.0% / 3.1%** |
| `metro_transit` | 75.0% / 77.3% / 85.0% / 15.6% | **87.5% / 86.4% / 95.0% / 9.4%** |
| `pinecrest_hoa` | 88.5% / 87.5% / 93.3% / 7.7% | **92.3% / 93.3% / 93.3% / 3.9%** |
| `single_faq_site` | 100.0% / 100.0% / 100.0% / 0.0% | **100.0% / 100.0% / 100.0% / 0.0%** |
| `blank_clinic` | 100.0% / n/a / n/a / 0.0% | **100.0% / n/a / n/a / 0.0%** |

### Key category shifts (baseline → frozen candidate)
- `draft_only` false accepts: **`7 → 1`** (`93.8%` correct fallbacks)
- `out_of_scope` false accepts: **`6 → 2`**
- `ambiguous` false accepts: **`5 → 4`**
- `synonym` recall: **`4/7 → 6/7`**
- `short_incomplete` recall: **`14/15 → 15/15`**
- `typo` recall: **`7/8 → 6/8`** (single regression `CD-03`)
- `confusable_pair` (`9/9`), `paraphrase` (`24/24`), `exact` (`4/4`), `single_faq` (`2/2`), `cross_project` (`0` leaks), `empty_project` (`6/6` FB): unchanged.

### Remaining candidate failures (`12/132`: `7` false accepts, `5` unnecessary fallbacks)
- **False accepts (`7`):** `PC-16` `"When does it open?"` (`0.612`, m=`0.312`), `MT-22` onboard Wi-Fi (`0.530`), `MT-21` `"When is the next train?"` (`0.529`), `MT-23` overnight station parking (`0.527`), `CD-20` `"Can I change my appointment?"` (`0.500`), `CD-26` draft-only braces (`0.465`), `HB-21` `"Tell me about fees"` (`0.439`).
- **Unnecessary fallbacks (`5`):** `MT-14` `"lost and fond umbrella"` (`0.112`), `CD-07` `"need to push back tomorrow's visit"` (`0.323`), `HB-31` `"$250k coverage"` (`0.328`), `PC-14` `"list my townhouse on Vrbo"` (`0.394`, m=`0.004`), `CD-03` `"book dentl cleening"` (`0.417`).

## 4. Computational Cost & Storage (Local macOS ARM64 CPU)

Hardware: `Darwin arm64`, `Python 3.11.18`, `PyTorch 2.16.0` (CPU). *Note: Linux AMD64 production latency differs (see [`docs/retrieval-performance.md`](retrieval-performance.md)).*

| FAQs | Index Q (ms) | Index Q+A (ms) | Base E2E p50 / p95 (ms) | Margin Q+A Score p50 / p95 (ms) | Char+QA E2E p50 / p95 (ms) | BM25+QA E2E p50 / p95 (ms) | Vector Storage (1 vec, raw / BSON) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 11.4 | 17.5 | 4.7 / 10.1 | 0.03 / 1.13 | 6.0 / 11.5 | 4.8 / 10.2 | 15 KB / 30 KB |
| 100 | 103.8 | 148.5 | 4.5 / 5.8 | 0.08 / 0.11 | 15.6 / 16.5 | 5.1 / 5.8 | 150 KB / 300 KB |
| 500 | 360.3 | 566.3 | 5.5 / 6.8 | 0.10 / 0.16 | 61.0 / 73.5 | 8.5 / 10.1 | 750 KB / 1.5 MB |
| 1,000 | 699.9 | 1,214.3 | 4.9 / 7.4 | 0.14 / 0.16 | 115.8 / 145.2 | 10.9 / 13.1 | 1.5 MB / 3.0 MB |

`E3_qaComb_t0.425_m0.06` adds **zero** extra vector storage (`1 × 384`-dim per FAQ) and only a one-time cold re-index cost (`+0.51s` per 1,000 FAQs on local CPU). **Comparability note:** The local table above reports `margin_score_p50_ms` (scoring-only on `emb_q`, `n=10` queries/size) rather than full end-to-end `emb_qa` + FastAPI + MongoDB latency; end-to-end Linux AMD64 API latency is measured separately during Stage 4.2 via `benchmarks/http_retrieval.py`. By contrast, character n-gram TF-IDF added `+110.8 ms` p50 at 1,000 FAQs without beating pure `E3_qaComb` on dev.

## 5. Compatibility & Migration Implications (When Implementing Later)

If approved for a separate production PR:
1. Bump `MODEL_KEY` (or store an `embedding.format` / `text` field matching `f"{question} {answer}"`) so existing Q-only cached embeddings are cleanly treated as stale and recomputed lazily on first query without a destructive migration.
2. Invalidate `embedding` atomically on **answer** edits as well as **question** edits in `backend/repository.py:update_faq`.
3. Note MiniLM's `256`-token truncation limit for very long FAQ answers (none triggered in either dataset, max `51` tokens).
4. Ensure `/ask` and `/admin/projects/{id}/test-search` share the exact same `min_sim` and `min_margin` check (preserving `persist_embeddings=False` and read-only inbox behavior).

## 6. Recommendation

**Option E — Adopt a justified FAQ context (`Q+A` combined embedding) + top-two confidence-margin guard (`min_sim=0.425`, `min_margin=0.06`) in a separate approved production PR.**

It represents a **preferred engineering trade-off** (not strict mathematical dominance): on `fresh` (`n=132`), the fixed reference comparator `ref_thr_0.500` (not the dev-selected `≥90%` precision threshold `0.525`) achieved fewer incorrect answers (`6` / `4.55%` errR, `10.9%` FAR) than `E3_qaComb_t0.425_m0.06` (`7` / `5.30%` errR, `12.7%` FAR), but with substantially lower recall (`77.9%` vs `93.5%`) and lower decision accuracy (`82.6%` vs `90.9%`).

**Target check:** `incorrect_answer_rate_all` reached **`5.30%`** (`7/132`), which **did not meet** the aspirational `<5%` target (`+0.30 pp` above target). It was accepted as an experimental engineering trade-off, not a production accuracy guarantee.

## 7. Reproduction Commands

```sh
# 1. Run Experiments A–E on Stage 4 development set (208 English queries)
HF_HUB_OFFLINE=1 python backend/experiment_retrieval_stage41.py dev \
  --dataset backend/tests/retrieval_eval_dataset.json \
  --output benchmarks/stage41_dev_experiments.json

# 2. Single-pass evaluation of frozen candidate + CPU latency benchmark
HF_HUB_OFFLINE=1 python backend/experiment_retrieval_stage41.py eval-frozen \
  --dataset backend/tests/retrieval_eval_fresh_v2.json \
  --expected-sha256 dc031ac06c315e5ce1895d0c05bb325bd04894ef1b37efa8e6ea86b40d345a7e \
  --candidate-json '{"name":"E3_qaComb_t0.425_m0.06","group":"E","kind":"sem_qa","min_sim":0.425,"min_margin":0.06}' \
  --output benchmarks/stage41_fresh_eval_results.json \
  --benchmark
```
