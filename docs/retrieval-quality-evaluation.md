# Stage 4 — Semantic Retrieval Quality & Threshold Evaluation

Authoritative evaluation report for IntelliFAQ's production semantic retrieval pipeline.
**No production model, ranking logic, or confidence threshold was changed in this evaluation.**

- **Baseline `main`:** `7d152c7b2821ce2011b2031a1054996c418f9c01` (tree `b1fb106f04ccb0e0d370012bcb37e9ac0b62e18c`; PR `#169` candidate `36814c44e034956985b6f89491da853262c5dd78`)
- **Dataset:** [`backend/tests/retrieval_eval_dataset.json`](../backend/tests/retrieval_eval_dataset.json) (`v1.0.0`)
- **Evaluator:** [`backend/evaluate_retrieval_suite.py`](../backend/evaluate_retrieval_suite.py)
- **Raw results artifact:** [`benchmarks/retrieval_quality_results.json`](../benchmarks/retrieval_quality_results.json)

## 1. Verified Production Retrieval Architecture

| Setting | Verified Value | Source |
| --- | --- | --- |
| Model | `sentence-transformers/all-MiniLM-L6-v2` | `backend/model_config.py` |
| Pinned revision | `1110a243fdf4706b3f48f1d95db1a4f5529b4d41` | `backend/model_config.py` |
| Embedding dimension | `384` | `model.get_embedding_dimension()` |
| Indexed text | Published FAQ `question` field only (`answer` not embedded) | `backend/chatbot.py` |
| Similarity metric | Cosine similarity (`sentence_transformers.util.cos_sim`) | `backend/chatbot.py` |
| Score rounding | `round(float(score), 3)` before threshold comparison | `backend/chatbot.py` |
| Default threshold | `LOW_CONFIDENCE_THRESHOLD = 0.4` | `backend/app.py` |
| Inference device | Local CPU (`device=cpu` in production container) | `Dockerfile` / `chatbot.py` |
| Filtering & isolation | `project_id` + `published: true` (or legacy missing `published`) | `backend/repository.py` |
| Visitor vs admin parity | `/ask` and `/admin/projects/{project_id}/test-search` share `match_best_faq`; `test-search` passes `persist_embeddings=False` and never writes to the inbox | `backend/app.py` |

## 2. Reproduction of Historical 16-Case Baseline

Running the unmodified `backend/evaluate_retrieval.py` against `backend/tests/retrieval_cases.json` reproduced the historical counts identically:

| Threshold | Correct | Incorrect | Unnecessary Fallback | Correct Fallback |
| --- | ---: | ---: | ---: | ---: |
| `0.400` | 6 | 4 | 2 | 4 |
| `0.425` | 5 | 0 | 3 | 8 |

Note: `evaluate_retrieval.py` hits HTTP `429` after 60 requests because it runs `16 × 8 = 128` sequential `/ask` calls inside the 60/min `SearchBudget` window; `Q03` (Telugu query against English FAQ) scored `0.139` at `0.4`. The new `evaluate_retrieval_suite.py` computes embeddings once per unique question/query and bypasses `SearchBudget` only inside its offline harness.

## 3. Dataset & Leakage Prevention

**Totals:** `220` fictional, non-sensitive queries (`208` primary English + `12` separately reported exploratory multilingual/mixed queries) across `5` isolated projects (`40` published FAQs, `9` unpublished draft FAQs):

| Project | Domain | Published FAQs | Draft FAQs | Primary Queries |
| --- | --- | ---: | ---: | ---: |
| `cloudnote_docs` | Software product documentation | 10 | 2 | 50 |
| `northstar_shop` | E-commerce customer support | 10 | 2 | 50 |
| `harbor_edu` | Educational institution | 10 | 2 | 50 |
| `oakridge_lib` | Library / public information | 10 | 2 | 50 |
| `empty_portal` | Empty / draft-only knowledge base | 0 | 1 | 8 |

**Category distribution:** `exact` (8), `paraphrase` (37), `short_incomplete` (21), `synonym` (18), `informal` (16), `typo` (16), `confusable_pair` (20), `ambiguous` (16), `out_of_scope` (20), `draft_only` (16), `cross_project` (12), `empty_project` (8), plus `exploratory_multilingual` (12, excluded from threshold selection).

**Zero-leakage partitions (primary English, grouped by `family_id`):**
- `dev`: `84` queries (40.4%)
- `val`: `56` queries (26.9%)
- `test` (held-out unseen FAQ paraphrase families): `68` queries (32.7%)
- `exploratory`: `12` multilingual/mixed queries

The evaluator asserts that no `family_id` spans multiple splits and no answerable query points to a draft or cross-project FAQ. Threshold trade-offs were inspected strictly on `dev` / `val` / `dev+val` before revealing the held-out `test` split.

## 4. Metric Definitions

- **Answer precision:** `correct / (correct + incorrect_answerable + false_accept_unanswerable)`
- **Answerable recall:** `correct / answerable`
- **Overall decision accuracy:** `(correct + correct_fallback) / total`
- **Answer coverage:** `(correct + incorrect_answerable + false_accept_unanswerable) / total`
- **False accept rate (FAR):** `false_accept_unanswerable / unanswerable`
- **Incorrect-answer rate (all queries):** `(incorrect_answerable + false_accept_unanswerable) / total`

## 5. Threshold Comparison Results (CPU, Offline)

Environment: `Python 3.11.18`, `PyTorch 2.16.0` (CPU), `Darwin arm64`, `model_load=0.173s`, `encode_and_score=0.384s`, total runtime with live API verification `11.065s`.

### `dev + val` (140 queries — used for threshold review)

| Threshold | Correct | Wrong Ans | False Acc | Correct FB | Unnec FB | Prec | Recall | Acc | Cov | FAR | ErrR |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0.350` | 87 | 2 | 20 | 25 | 6 | 79.8% | 91.6% | 80.0% | 77.9% | 44.4% | 15.7% |
| `0.375` | 85 | 2 | 16 | 29 | 8 | 82.5% | 89.5% | 81.4% | 73.6% | 35.6% | 12.9% |
| **`0.400`** | **81** | **2** | **13** | **32** | **12** | **84.4%** | **85.3%** | **80.7%** | **68.6%** | **28.9%** | **10.7%** |
| `0.425` | 79 | 2 | 10 | 35 | 14 | 86.8% | 83.2% | 81.4% | 65.0% | 22.2% | 8.6% |
| `0.450` | 75 | 1 | 8 | 37 | 19 | 89.3% | 78.9% | 80.0% | 60.0% | 17.8% | 6.4% |
| `0.475` | 71 | 0 | 7 | 38 | 24 | 91.0% | 74.7% | 77.9% | 55.7% | 15.6% | 5.0% |
| `0.500` | 68 | 0 | 6 | 39 | 27 | 91.9% | 71.6% | 76.4% | 52.9% | 13.3% | 4.3% |
| `0.525` | 60 | 0 | 2 | 43 | 35 | 96.8% | 63.2% | 73.6% | 44.3% | 4.4% | 1.4% |
| `0.550` | 53 | 0 | 1 | 44 | 42 | 98.2% | 55.8% | 69.3% | 38.6% | 2.2% | 0.7% |

### Held-out `test` (68 queries — unseen FAQ paraphrase families)

| Threshold | Correct | Wrong Ans | False Acc | Correct FB | Unnec FB | Prec | Recall | Acc | Cov | FAR | ErrR |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0.350` | 28 | 4 | 10 | 17 | 9 | 66.7% | 68.3% | 66.2% | 61.8% | 37.0% | 20.6% |
| `0.375` | 28 | 4 | 9 | 18 | 9 | 68.3% | 68.3% | 67.6% | 60.3% | 33.3% | 19.1% |
| **`0.400`** | **25** | **3** | **6** | **21** | **13** | **73.5%** | **61.0%** | **67.6%** | **50.0%** | **22.2%** | **13.2%** |
| `0.425` | 22 | 2 | 5 | 22 | 17 | 75.9% | 53.7% | 64.7% | 42.6% | 18.5% | 10.3% |
| `0.450` | 21 | 2 | 5 | 22 | 18 | 75.0% | 51.2% | 63.2% | 41.2% | 18.5% | 10.3% |
| `0.475` | 21 | 2 | 4 | 23 | 18 | 77.8% | 51.2% | 64.7% | 39.7% | 14.8% | 8.8% |
| `0.500` | 19 | 2 | 4 | 23 | 20 | 76.0% | 46.3% | 61.8% | 36.8% | 14.8% | 8.8% |
| `0.525` | 18 | 2 | 3 | 24 | 21 | 78.3% | 43.9% | 61.8% | 33.8% | 11.1% | 7.3% |
| `0.550` | 17 | 1 | 3 | 24 | 23 | 80.9% | 41.5% | 60.3% | 30.9% | 11.1% | 5.9% |

### All primary English queries (`208` queries)

| Threshold | Correct | Wrong Ans | False Acc | Correct FB | Unnec FB | Prec | Recall | Acc | Cov | FAR | ErrR |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0.350` | 115 | 6 | 30 | 42 | 15 | 76.2% | 84.6% | 75.5% | 72.6% | 41.7% | 17.3% |
| `0.375` | 113 | 6 | 25 | 47 | 17 | 78.5% | 83.1% | 76.9% | 69.2% | 34.7% | 14.9% |
| **`0.400`** | **106** | **5** | **19** | **53** | **25** | **81.5%** | **77.9%** | **76.4%** | **62.5%** | **26.4%** | **11.5%** |
| `0.425` | 101 | 4 | 15 | 57 | 31 | 84.2% | 74.3% | 76.0% | 57.7% | 20.8% | 9.1% |
| `0.450` | 96 | 3 | 13 | 59 | 37 | 85.7% | 70.6% | 74.5% | 53.8% | 18.1% | 7.7% |
| `0.475` | 92 | 2 | 11 | 61 | 42 | 87.6% | 67.6% | 73.6% | 50.5% | 15.3% | 6.2% |
| `0.500` | 87 | 2 | 10 | 62 | 47 | 87.9% | 64.0% | 71.6% | 47.6% | 13.9% | 5.8% |
| `0.525` | 78 | 2 | 5 | 67 | 56 | 91.8% | 57.4% | 69.7% | 40.9% | 6.9% | 3.4% |
| `0.550` | 70 | 1 | 4 | 68 | 65 | 93.3% | 51.5% | 66.3% | 36.1% | 5.6% | 2.4% |

## 6. Per-Project & Per-Category Breakdown at `0.400`

### By project (`all_primary`)

| Project | Total | Correct | Wrong Ans | False Acc | Correct FB | Unnec FB | Prec | Recall | Acc | FAR | ErrR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cloudnote_docs` | 50 | 23 | 0 | 4 | 12 | 11 | 85.2% | 67.6% | 70.0% | 25.0% | 8.0% |
| `empty_portal` | 8 | 0 | 0 | 0 | 8 | 0 | n/a | n/a | 100.0% | 0.0% | 0.0% |
| `harbor_edu` | 50 | 26 | 1 | 5 | 11 | 7 | 81.3% | 76.5% | 74.0% | 31.3% | 12.0% |
| `northstar_shop` | 50 | 31 | 0 | 8 | 8 | 3 | 79.5% | 91.2% | 78.0% | 50.0% | 16.0% |
| `oakridge_lib` | 50 | 26 | 4 | 2 | 14 | 4 | 81.3% | 76.5% | 80.0% | 12.5% | 12.0% |

### By category (`all_primary`)

| Category | Total | Correct | Wrong Ans | False Acc | Correct FB | Unnec FB | Prec | Recall | Acc | ErrR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `exact` | 8 | 8 | 0 | 0 | 0 | 0 | 100.0% | 100.0% | 100.0% | 0.0% |
| `short_incomplete` | 21 | 19 | 0 | 0 | 0 | 2 | 100.0% | 90.5% | 90.5% | 0.0% |
| `paraphrase` | 37 | 33 | 1 | 0 | 0 | 3 | 97.1% | 89.2% | 89.2% | 2.7% |
| `informal` | 16 | 12 | 0 | 0 | 0 | 4 | 100.0% | 75.0% | 75.0% | 0.0% |
| `confusable_pair` | 20 | 15 | 1 | 0 | 0 | 4 | 93.8% | 75.0% | 75.0% | 5.0% |
| `synonym` | 18 | 13 | 1 | 0 | 0 | 4 | 92.9% | 72.2% | 72.2% | 5.6% |
| `typo` | 16 | 6 | 2 | 0 | 0 | 8 | 75.0% | 37.5% | 37.5% | 12.5% |
| `empty_project` | 8 | 0 | 0 | 0 | 8 | 0 | n/a | n/a | 100.0% | 0.0% |
| `cross_project` | 12 | 0 | 0 | 1 | 11 | 0 | 0.0% | n/a | 91.7% | 8.3% |
| `out_of_scope` | 20 | 0 | 0 | 6 | 14 | 0 | 0.0% | n/a | 70.0% | 30.0% |
| `draft_only` | 16 | 0 | 0 | 5 | 11 | 0 | 0.0% | n/a | 68.8% | 31.3% |
| `ambiguous` | 16 | 0 | 0 | 7 | 9 | 0 | 0.0% | n/a | 56.3% | 43.8% |

### Exploratory multilingual / mixed-language (`12` queries — excluded from threshold selection)

At `0.400`: **`1/11` recall (9.1%)**, `1` wrong answer (`ML-001` Telugu+English `"CloudNote"` matched wrong FAQ `CN-F03` at `0.547` solely on brand overlap), `1/1` correct fallback (`ML-012`), `9` unnecessary fallbacks. Only the heavily English code-mixed query (`ML-006`, `"Gift card balance ..."`) matched correctly (`0.697`). **Confirms `all-MiniLM-L6-v2` is English-dominant and should not be advertised as multilingual.**

## 7. Failure-Case Analysis & Root Causes

1. **High-confidence false accepts cannot be solved by a single threshold (embedding limitation):**
   - `HE-031` `"What is the deadline?"` → `HE-F05` (`0.645`, runner-up `HE-F01` `0.545`) — ambiguous query with generic noun overlap.
   - `NS-034` `"Tell me about shipping"` → `NS-F05` (`0.583`, runner-up `NS-F06` `0.540`, margin `0.043`).
   - `NS-043` `"Is a five-year extended warranty add-on available?"` (draft-only!) → published 1-year warranty `NS-F10` (`0.582`).
   - `OL-034` `"How long can I keep it?"` → `OL-F02` (`0.550`).
   - `NS-031` `"What is my order status?"` → `NS-F02` (`0.530`).
   - `CN-038` `"Can CloudNote transcribe Zoom meetings automatically?"` → `CN-F03` (`0.520`, brand-name boost).
   - `CN-048` `"How do I reserve a group meeting room?"` (cross-project!) → `CN-F05` (`0.505`).
2. **Closely related FAQ ranking ambiguity (`wrong answer` on answerable queries):**
   - `OL-011` `"lost book replacment charge"` → `OL-F03` (`0.555`) instead of `OL-F04` (`0.500`).
   - `OL-010` `"My toddler spilled coffee all over a borrowed picture book—what do I pay?"` → `OL-F03` (`0.424`) vs `OL-F04` (`0.419`, margin `0.005`).
   - `OL-002` `"Can I extend the due date on a novel I checked out?"` → `OL-F03` (`0.441`) instead of `OL-F01` (`0.353`).
   - `HE-026` `"When do semester vehicle decals go on sale?"` → `HE-F01` (`0.529`) instead of `HE-F09`.
3. **Typo sensitivity (WordPiece subword collapse):**
   - `typo` recall was only `37.5%` (`6/16`): `"forgot passwrd"` (`0.199`), `"cancle my subcription plz"` (`0.172`), `"fall tution deadlien"` (`0.177`), `"electornics waranty length"` (`0.054`).
4. **Question-only embedding gap:**
   - Only `faq["question"]` is embedded; answer text containing clarifying terms (e.g., `"backup codes"`, `"add or drop"`, `"W"`) is not indexed.
5. **Draft exclusion, cross-project isolation, and empty projects (live API verified):**
   - `test-search` checked across all `220` queries and `/ask` across `98` stratified/edge queries: **`0` mismatches**, **`0` draft leaks**, **`0` cross-project leaks**, **`0` inbox writes** and **`0` embedding writes** from `test-search`, and **`40` cached embeddings** / **`50` inbox records** from `/ask`.
   - Note: *DB-level exclusion works 100%*; draft-only false accepts happen solely because queries match a *published* neighbor in the same project.

## 8. Threshold Recommendation

**Recommendation: Retain threshold `0.4` temporarily — do NOT change the production threshold in this PR.**

Rationale:
- The historical 16-case finding that `0.425` eliminates wrong answers **does not generalize**: on `all_primary` (`n=208`), `0.425` still returns `19` wrong answers (`20.8%` FAR, `9.1%` overall error rate); on held-out `test` (`n=68`), `0.425` lowers overall decision accuracy (`67.6% → 64.7%`) and cuts recall by `7.3 pp` (`61.0% → 53.7%`) while reducing error rate by only `2.9 pp` (`13.2% → 10.3%`).
- `0.425`–`0.450` is strictly a precision-vs-coverage trade-off (`0.450` raises `all_primary` precision `81.5% → 85.7%` and lowers error rate `11.5% → 7.7%`, at a cost of `-7.3 pp` recall).
- The highest-confidence errors (`0.50–0.65`) require structural improvements rather than threshold tuning.

**Smallest evidence-backed next steps (do not implement automatically without maintainer approval):**
1. Guide administrators to write distinct FAQ questions and avoid near-duplicate scope overlap (and document that unpublished drafts or near-domain questions can match neighboring published FAQs).
2. Document explicitly that semantic retrieval is **English-only** under `all-MiniLM-L6-v2`.
3. Collect anonymized real-world queries from the unanswered inbox before deciding whether to adopt a higher threshold (e.g., `0.425`–`0.450`) or evaluate minimal retrieval upgrades (e.g., question+answer text, top-1/top-2 margin guard, or lightweight lexical/BM25 hybrid scoring).

## 9. Limitations

- Synthetic, author-written English queries across 4 fictional domains are **not** equivalent to real production visitor traffic.
- Single-label ground truth assumes each query maps cleanly to one FAQ or fallback; borderline real user queries can legitimately be ambiguous.
- `all_primary` has `208` queries (`68` held-out); confidence intervals at this sample size span roughly `±5–10 pp`.
- Local evaluation used macOS ARM64 CPU PyTorch `2.16.0`; production Docker uses Linux AMD64 CPU PyTorch `2.15.0+cpu` with the exact same pinned model revision.

## 10. Reproduction Commands

```sh
# 1. Historical 16-case baseline (note: hits HTTP 429 on req #61 due to 60/min SearchBudget)
cd backend
INTELLIFAQ_TEST_MONGO_URI=mongodb://127.0.0.1:27017 python evaluate_retrieval.py

# 2. Full Stage 4 evaluation + live /ask and test-search parity check
cd ..
INTELLIFAQ_TEST_MONGO_URI=mongodb://127.0.0.1:27017 python backend/evaluate_retrieval_suite.py \
  --dataset backend/tests/retrieval_eval_dataset.json \
  --output benchmarks/retrieval_quality_results.json \
  --thresholds 0.35 0.375 0.4 0.425 0.45 0.475 0.5 0.525 0.55 \
  --frozen-threshold 0.4 \
  --verify-api
```
