"""Stage 4.1 controlled retrieval improvement experiments (offline, non-production).

Evaluates Experiments A–E without modifying production retrieval code, database
schemas, or LOW_CONFIDENCE_THRESHOLD:
  A: Threshold-only baseline (Q-only MiniLM cosine, 3dp rounded)
  B: Top-two similarity margin guard (Q-only)
  C: Additional FAQ semantic context (Q+A combined, separate Q/A score fusion)
  D: Lightweight lexical + semantic retrieval (char n-gram TF-IDF, word BM25, token Jaccard)
  E: Combined rules justified by A–D (best context/lexical + margin guard)

Run development phase against Stage 4's 208 English queries FIRST, freeze ONE
candidate configuration, then evaluate ONCE against the SHA-256-frozen fresh
independent dataset (backend/tests/retrieval_eval_fresh_v2.json).
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import platform
import re
import sys
import time

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

WORD_RE = re.compile(r"[a-z0-9]+")
STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does",
    "for", "from", "how", "i", "if", "in", "is", "it", "me", "my", "of",
    "on", "or", "our", "the", "this", "to", "what", "when", "where", "which",
    "who", "will", "with", "you", "your",
}


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tokenize(text: str, *, drop_stop: bool = False) -> list[str]:
    tokens = WORD_RE.findall(text.lower())
    if drop_stop:
        filtered = [t for t in tokens if t not in STOPWORDS]
        return filtered or tokens
    return tokens


def char_ngram_counts(text: str, lo: int = 3, hi: int = 5) -> Counter:
    cleaned = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", text.lower())).strip()
    counts: Counter = Counter()
    if not cleaned:
        return counts
    for word in cleaned.split(" "):
        padded = f"<{word}>"
        n = len(padded)
        for k in range(lo, hi + 1):
            if n >= k:
                for i in range(n - k + 1):
                    counts[padded[i : i + k]] += 1
    return counts


def char_tfidf_scores(query: str, docs: list[str]) -> list[float]:
    if not docs:
        return []
    doc_tf = [char_ngram_counts(d) for d in docs]
    n_docs = len(docs)
    df: Counter = Counter()
    for tf in doc_tf:
        for gram in tf:
            df[gram] += 1
    idf = {g: math.log((1 + n_docs) / (1 + c)) + 1.0 for g, c in df.items()}

    def vec_norm(tf: Counter) -> float:
        return math.sqrt(sum((cnt * idf.get(g, 0.0)) ** 2 for g, cnt in tf.items()))

    q_tf = char_ngram_counts(query)
    q_norm = math.sqrt(sum((cnt * idf[g]) ** 2 for g, cnt in q_tf.items() if g in idf))
    if q_norm == 0.0:
        return [0.0] * n_docs

    scores = []
    for tf in doc_tf:
        dn = vec_norm(tf)
        if dn == 0.0:
            scores.append(0.0)
            continue
        dot = sum(q_tf[g] * tf[g] * (idf[g] ** 2) for g in q_tf if g in tf and g in idf)
        scores.append(dot / (q_norm * dn))
    return scores


def bm25_norm_scores(query: str, docs: list[str], k1: float = 1.2, b: float = 0.75, scale: float = 4.0) -> list[float]:
    if not docs:
        return []
    toks = [tokenize(d, drop_stop=True) for d in docs]
    n_docs = len(docs)
    avgdl = sum(len(t) for t in toks) / max(1, n_docs)
    df: Counter = Counter()
    for t in toks:
        for w in set(t):
            df[w] += 1
    q_toks = tokenize(query, drop_stop=True)
    out = []
    for t in toks:
        dl = len(t)
        tf = Counter(t)
        raw = 0.0
        for w in q_toks:
            if w not in tf:
                continue
            n_q = df[w]
            idf = math.log(1.0 + (n_docs - n_q + 0.5) / (n_q + 0.5))
            num = tf[w] * (k1 + 1.0)
            den = tf[w] + k1 * (1.0 - b + b * dl / max(1.0, avgdl))
            raw += idf * (num / den)
        # Smooth saturation into [0, 1) without query-dependent max scaling.
        out.append(raw / (raw + scale) if raw > 0.0 else 0.0)
    return out


def jaccard_scores(query: str, docs: list[str]) -> list[float]:
    q = set(tokenize(query, drop_stop=True))
    if not q:
        return [0.0] * len(docs)
    out = []
    for d in docs:
        dt = set(tokenize(d, drop_stop=True))
        union = len(q | dt)
        out.append(len(q & dt) / union if union else 0.0)
    return out


def load_dataset(path: Path, *, exclude_exploratory: bool = True) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    projects = {p["id"] for p in data["projects"]}
    faqs = {f["id"]: f for f in data["faqs"]}
    queries = []
    for q in data["queries"]:
        if exclude_exploratory and q.get("split") == "exploratory":
            continue
        assert q["project"] in projects
        if q["answerable"]:
            assert faqs[q["expected"]]["published"] is True
            assert faqs[q["expected"]]["project"] == q["project"]
        else:
            assert q["expected"] == "fallback"
        queries.append(q)
    return {**data, "queries": queries}


def precompute_signals(data: dict, model) -> tuple[list[dict], dict]:
    import torch
    from sentence_transformers import util

    pub_by_proj: dict[str, list[dict]] = defaultdict(list)
    for f in data["faqs"]:
        if f["published"]:
            pub_by_proj[f["project"]].append(f)

    t0 = time.perf_counter()
    proj_index = {}
    for p in data["projects"]:
        pid = p["id"]
        faqs = pub_by_proj.get(pid, [])
        if not faqs:
            proj_index[pid] = None
            continue
        qs = [f["question"] for f in faqs]
        ans = [f["answer"] for f in faqs]
        qas = [f"{f['question']} {f['answer']}" for f in faqs]
        # Measure Q+A token truncation risk vs MiniLM max_seq_length.
        max_len = model.max_seq_length
        tok_lens = [len(model.tokenizer.encode(t, add_special_tokens=True, truncation=False)) for t in qas]
        q_emb = model.encode(qs, convert_to_tensor=True)
        a_emb = model.encode(ans, convert_to_tensor=True)
        qa_emb = model.encode(qas, convert_to_tensor=True)
        proj_index[pid] = {
            "ids": [f["id"] for f in faqs],
            "questions": qs,
            "answers": ans,
            "qas": qas,
            "q_emb": q_emb,
            "a_emb": a_emb,
            "qa_emb": qa_emb,
            "qa_truncated": sum(1 for tl in tok_lens if tl > max_len),
            "qa_max_tokens": max(tok_lens),
        }

    q_texts = [q["query"] for q in data["queries"]]
    q_vecs = model.encode(q_texts, convert_to_tensor=True)

    rows = []
    for idx, q in enumerate(data["queries"]):
        info = proj_index[q["project"]]
        if info is None:
            rows.append({
                "id": q["id"], "project": q["project"], "category": q["category"],
                "split": q.get("split", "fresh_test"), "answerable": q["answerable"],
                "expected": q["expected"], "query": q["query"],
                "ids": [], "sim_q": [], "sim_a": [], "sim_qa": [],
                "char_q": [], "bm25_q": [], "jacc_q": [],
                "char_qa": [], "bm25_qa": [],
            })
            continue
        qv = q_vecs[idx]
        sim_q = [float(x) for x in util.cos_sim(qv, info["q_emb"])[0].tolist()]
        sim_a = [float(x) for x in util.cos_sim(qv, info["a_emb"])[0].tolist()]
        sim_qa = [float(x) for x in util.cos_sim(qv, info["qa_emb"])[0].tolist()]
        char_q = char_tfidf_scores(q["query"], info["questions"])
        bm25_q = bm25_norm_scores(q["query"], info["questions"])
        jacc_q = jaccard_scores(q["query"], info["questions"])
        char_qa = char_tfidf_scores(q["query"], info["qas"])
        bm25_qa = bm25_norm_scores(q["query"], info["qas"])
        rows.append({
            "id": q["id"], "project": q["project"], "category": q["category"],
            "split": q.get("split", "fresh_test"), "answerable": q["answerable"],
            "expected": q["expected"], "query": q["query"],
            "ids": info["ids"],
            "sim_q": sim_q, "sim_a": sim_a, "sim_qa": sim_qa,
            "char_q": char_q, "bm25_q": bm25_q, "jacc_q": jacc_q,
            "char_qa": char_qa, "bm25_qa": bm25_qa,
        })

    stats = {
        "index_and_score_seconds": round(time.perf_counter() - t0, 3),
        "qa_truncated_faqs": sum(v["qa_truncated"] for v in proj_index.values() if v),
        "qa_max_tokens": max((v["qa_max_tokens"] for v in proj_index.values() if v), default=0),
        "model_max_seq_length": int(model.max_seq_length),
    }
    return rows, stats


def decide(row: dict, scores: list[float], min_sim: float, min_margin: float = 0.0) -> tuple[str | None, float, float | None]:
    if not row["ids"]:
        return None, 0.0, None
    # Deterministic tie-breaking: descending rounded score, then ascending FAQ id.
    ranked = sorted(
        ((round(s, 3), fid) for s, fid in zip(scores, row["ids"], strict=True)),
        key=lambda item: (-item[0], item[1]),
    )
    top_score, top_id = ranked[0]
    if top_score < min_sim:
        return None, top_score, (round(top_score - ranked[1][0], 3) if len(ranked) > 1 else None)
    if len(ranked) > 1:
        margin = round(top_score - ranked[1][0], 3)
        if margin < min_margin:
            return None, top_score, margin
        return top_id, top_score, margin
    return top_id, top_score, None


def compute_scores(row: dict, cfg: dict) -> list[float]:
    n = len(row["ids"])
    if n == 0:
        return []
    kind = cfg["kind"]
    if kind == "sem_q":
        return row["sim_q"]
    if kind == "sem_qa":
        return row["sim_qa"]
    if kind == "qa_fused":
        wq = cfg["w_q"]
        return [wq * q + (1.0 - wq) * a for q, a in zip(row["sim_q"], row["sim_a"])]
    if kind == "lex_char_q":
        a = cfg["alpha"]
        return [a * s + (1.0 - a) * l for s, l in zip(row["sim_q"], row["char_q"])]
    if kind == "lex_bm25_q":
        a = cfg["alpha"]
        return [a * s + (1.0 - a) * l for s, l in zip(row["sim_q"], row["bm25_q"])]
    if kind == "lex_jacc_q":
        a = cfg["alpha"]
        return [a * s + (1.0 - a) * l for s, l in zip(row["sim_q"], row["jacc_q"])]
    if kind == "lex_char_qa":
        a = cfg["alpha"]
        return [a * s + (1.0 - a) * l for s, l in zip(row["sim_qa"], row["char_qa"])]
    if kind == "lex_bm25_qa":
        a = cfg["alpha"]
        return [a * s + (1.0 - a) * l for s, l in zip(row["sim_qa"], row["bm25_qa"])]
    raise ValueError(f"Unknown config kind: {kind}")


def evaluate_config(rows: list[dict], cfg: dict) -> tuple[dict, list[dict]]:
    c = Counter()
    details = []
    min_sim = cfg["min_sim"]
    min_margin = cfg.get("min_margin", 0.0)
    for r in rows:
        sc = compute_scores(r, cfg)
        pred_id, top_score, margin = decide(r, sc, min_sim, min_margin)
        if pred_id is None:
            outcome = "correct_fallback" if not r["answerable"] else "unnecessary_fallback"
        elif r["answerable"] and pred_id == r["expected"]:
            outcome = "correct"
        elif r["answerable"]:
            outcome = "incorrect_answerable"
        else:
            outcome = "false_accept_unanswerable"
        c[outcome] += 1
        details.append({
            "id": r["id"], "project": r["project"], "category": r["category"],
            "answerable": r["answerable"], "expected": r["expected"],
            "predicted": pred_id if pred_id is not None else "fallback",
            "score": top_score, "margin": margin, "outcome": outcome,
            "query": r["query"],
        })

    tot = len(rows)
    ans = sum(1 for r in rows if r["answerable"])
    unans = tot - ans
    cor = c["correct"]
    i_ans = c["incorrect_answerable"]
    fa_un = c["false_accept_unanswerable"]
    inc = i_ans + fa_un
    answered = cor + inc
    cf = c["correct_fallback"]
    uf = c["unnecessary_fallback"]
    ratio = lambda a, b: round(a / b, 4) if b else None
    metrics = {
        "name": cfg["name"],
        "config": cfg,
        "total": tot, "answerable": ans, "unanswerable": unans,
        "correct": cor, "incorrect_answerable": i_ans, "false_accept_unanswerable": fa_un,
        "incorrect_total": inc, "correct_fallback": cf, "unnecessary_fallback": uf,
        "answer_precision": ratio(cor, answered),
        "answerable_recall": ratio(cor, ans),
        "overall_decision_accuracy": ratio(cor + cf, tot),
        "answer_coverage": ratio(answered, tot),
        "false_accept_rate_unanswerable": ratio(fa_un, unans),
        "incorrect_answer_rate_all": ratio(inc, tot),
    }
    return metrics, details


def group_eval(details: list[dict], key: str) -> dict:
    grouped = defaultdict(list)
    for d in details:
        grouped[d[key]].append(d)
    out = {}
    for name, items in sorted(grouped.items()):
        c = Counter(d["outcome"] for d in items)
        tot = len(items)
        ans = sum(1 for d in items if d["answerable"])
        unans = tot - ans
        cor = c["correct"]
        inc = c["incorrect_answerable"] + c["false_accept_unanswerable"]
        ratio = lambda a, b: round(a / b, 4) if b else None
        out[name] = {
            "total": tot, "correct": cor,
            "incorrect_answerable": c["incorrect_answerable"],
            "false_accept_unanswerable": c["false_accept_unanswerable"],
            "correct_fallback": c["correct_fallback"],
            "unnecessary_fallback": c["unnecessary_fallback"],
            "answer_precision": ratio(cor, cor + inc),
            "answerable_recall": ratio(cor, ans),
            "overall_decision_accuracy": ratio(cor + c["correct_fallback"], tot),
            "answer_coverage": ratio(cor + inc, tot),
            "false_accept_rate_unanswerable": ratio(c["false_accept_unanswerable"], unans),
            "incorrect_answer_rate_all": ratio(inc, tot),
        }
    return out


def build_candidate_grid() -> list[dict]:
    cfgs = []
    # Experiment A: threshold-only baseline
    for t in (0.35, 0.375, 0.40, 0.425, 0.45, 0.475, 0.50, 0.525, 0.55):
        cfgs.append({"name": f"A_thr_{t:.3f}", "group": "A", "kind": "sem_q", "min_sim": t, "min_margin": 0.0})
    # Experiment B: similarity + top-2 margin guard (Q-only)
    for t in (0.375, 0.40, 0.425, 0.45, 0.475):
        for m in (0.02, 0.04, 0.06, 0.08, 0.10):
            cfgs.append({"name": f"B_t{t:.3f}_m{m:.2f}", "group": "B", "kind": "sem_q", "min_sim": t, "min_margin": m})
    # Experiment C: FAQ context (Q+A combined & separate Q/A fusion)
    for t in (0.35, 0.40, 0.425, 0.45, 0.475, 0.50):
        cfgs.append({"name": f"C1_qa_comb_{t:.3f}", "group": "C", "kind": "sem_qa", "min_sim": t, "min_margin": 0.0})
    for wq in (0.6, 0.7, 0.8):
        for t in (0.35, 0.40, 0.425, 0.45, 0.475):
            cfgs.append({"name": f"C2_qa_w{wq:.1f}_{t:.3f}", "group": "C", "kind": "qa_fused", "w_q": wq, "min_sim": t, "min_margin": 0.0})
    # Experiment D: lightweight lexical + semantic (Q-only)
    for kind, label in (("lex_char_q", "D1_char"), ("lex_bm25_q", "D2_bm25"), ("lex_jacc_q", "D3_jacc")):
        for alpha in (0.65, 0.75, 0.85):
            for t in (0.30, 0.35, 0.375, 0.40, 0.425, 0.45):
                cfgs.append({"name": f"{label}_a{alpha:.2f}_{t:.3f}", "group": "D", "kind": kind, "alpha": alpha, "min_sim": t, "min_margin": 0.0})
    # Experiment E: targeted combinations (context + lexical, and margin guards)
    for kind, label in (("lex_char_qa", "E1_charQA"), ("lex_bm25_qa", "E2_bm25QA")):
        for alpha in (0.70, 0.80):
            for t in (0.35, 0.40, 0.425, 0.45, 0.475):
                for m in (0.0, 0.04, 0.06):
                    cfgs.append({"name": f"{label}_a{alpha:.2f}_t{t:.3f}_m{m:.2f}", "group": "E", "kind": kind, "alpha": alpha, "min_sim": t, "min_margin": m})
    for t in (0.40, 0.425, 0.45):
        for m in (0.04, 0.06):
            cfgs.append({"name": f"E3_qaComb_t{t:.3f}_m{m:.2f}", "group": "E", "kind": "sem_qa", "min_sim": t, "min_margin": m})
    for alpha in (0.75, 0.85):
        for t in (0.35, 0.375, 0.40, 0.425):
            for m in (0.04, 0.06):
                cfgs.append({"name": f"E4_charQ_a{alpha:.2f}_t{t:.3f}_m{m:.2f}", "group": "E", "kind": "lex_char_q", "alpha": alpha, "min_sim": t, "min_margin": m})
    return cfgs


def run_latency_benchmark(model, sizes=(10, 100, 500, 1000)) -> list[dict]:
    import torch
    from sentence_transformers import util

    base_qs = [
        "How do I reset my account password?",
        "What is the monthly subscription cancellation policy?",
        "When is the next payment deadline?",
        "How do I request a replacement card or fob?",
        "Where do I find parking near the main building?",
    ]
    base_as = [
        "Follow the reset link on the sign-in screen within 30 minutes to choose a new password.",
        "Open Billing settings and cancel anytime before the end of your current cycle.",
        "Invoices are due on the tenth calendar day of each month to avoid late charges.",
        "Submit a replacement request in the portal or call support to freeze the lost item.",
        "Complimentary validated parking is located in the rear garage beside the main entrance.",
    ]
    queries = [
        "forgot my login password",
        "cancel recurring plan",
        "lost card replacement fee",
        "where can I park my car",
        "when is payment due",
        "urgent after hours help",
        "add new member account",
        "how to contact support",
        "refund policy for delayed service",
        "can I bring my dog inside",
    ]

    def pctl(vals, pct):
        s = sorted(vals)
        idx = max(0, min(len(s) - 1, math.ceil(pct * len(s)) - 1))
        return round(s[idx] * 1000.0, 3)

    results = []
    # Warm up encoder
    model.encode("warm up encoder", convert_to_tensor=True)

    for size in sizes:
        docs_q = [f"{base_qs[i % len(base_qs)]} (item {i})" for i in range(size)]
        docs_qa = [f"{docs_q[i]} {base_as[i % len(base_as)]}" for i in range(size)]

        t0 = time.perf_counter()
        emb_q = model.encode(docs_q, convert_to_tensor=True)
        idx_q_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        t0 = time.perf_counter()
        emb_qa = model.encode(docs_qa, convert_to_tensor=True)
        idx_qa_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        emb_times = []
        base_score_times = []
        margin_score_times = []
        char_score_times = []
        bm25_score_times = []
        for q in queries:
            te0 = time.perf_counter()
            qv = model.encode(q, convert_to_tensor=True)
            te1 = time.perf_counter()
            emb_times.append(te1 - te0)

            ts0 = time.perf_counter()
            sims = util.cos_sim(qv, emb_q)[0]
            _ = int(sims.argmax().item())
            base_score_times.append(time.perf_counter() - ts0)

            tm0 = time.perf_counter()
            sims = util.cos_sim(qv, emb_q)[0]
            _ = torch.topk(sims, k=min(2, size))
            margin_score_times.append(time.perf_counter() - tm0)

            tc0 = time.perf_counter()
            sims = util.cos_sim(qv, emb_qa)[0].tolist()
            lx = char_tfidf_scores(q, docs_qa)
            _ = max(0.8 * s + 0.2 * l for s, l in zip(sims, lx))
            char_score_times.append(time.perf_counter() - tc0)

            tb0 = time.perf_counter()
            sims = util.cos_sim(qv, emb_qa)[0].tolist()
            bx = bm25_norm_scores(q, docs_qa)
            _ = max(0.8 * s + 0.2 * b for s, b in zip(sims, bx))
            bm25_score_times.append(time.perf_counter() - tb0)

        # Storage: 384 float32 embeddings serialized in MongoDB BSON/JSON
        vec_bytes_per_faq = int(emb_q.shape[1]) * 4  # raw float32 bytes
        bson_approx_per_faq = int(emb_q.shape[1]) * 8  # BSON float64 array
        results.append({
            "faqs": size,
            "index_q_ms": idx_q_ms,
            "index_qa_ms": idx_qa_ms,
            "query_embed_p50_ms": pctl(emb_times, 0.5),
            "query_embed_p95_ms": pctl(emb_times, 0.95),
            "baseline_score_p50_ms": pctl(base_score_times, 0.5),
            "baseline_score_p95_ms": pctl(base_score_times, 0.95),
            "margin_score_p50_ms": pctl(margin_score_times, 0.5),
            "margin_score_p95_ms": pctl(margin_score_times, 0.95),
            "char_qa_score_p50_ms": pctl(char_score_times, 0.5),
            "char_qa_score_p95_ms": pctl(char_score_times, 0.95),
            "bm25_qa_score_p50_ms": pctl(bm25_score_times, 0.5),
            "bm25_qa_score_p95_ms": pctl(bm25_score_times, 0.95),
            "baseline_e2e_p50_ms": pctl([e + s for e, s in zip(emb_times, base_score_times)], 0.5),
            "baseline_e2e_p95_ms": pctl([e + s for e, s in zip(emb_times, base_score_times)], 0.95),
            "char_qa_e2e_p50_ms": pctl([e + s for e, s in zip(emb_times, char_score_times)], 0.5),
            "char_qa_e2e_p95_ms": pctl([e + s for e, s in zip(emb_times, char_score_times)], 0.95),
            "bm25_qa_e2e_p50_ms": pctl([e + s for e, s in zip(emb_times, bm25_score_times)], 0.5),
            "bm25_qa_e2e_p95_ms": pctl([e + s for e, s in zip(emb_times, bm25_score_times)], 0.95),
            "raw_float32_kb_1vec": round(size * vec_bytes_per_faq / 1024, 1),
            "bson_float64_kb_1vec": round(size * bson_approx_per_faq / 1024, 1),
        })
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)

    p_dev = sub.add_parser("dev", help="Run Experiments A–E on Stage 4 development dataset")
    p_dev.add_argument("--dataset", type=Path, default=BACKEND_DIR / "tests/retrieval_eval_dataset.json")
    p_dev.add_argument("--output", type=Path, default=None)

    p_eval = sub.add_parser("eval-frozen", help="Evaluate baseline + ONE frozen candidate on fresh dataset")
    p_eval.add_argument("--dataset", type=Path, required=True)
    p_eval.add_argument("--candidate-json", type=str, required=True)
    p_eval.add_argument("--expected-sha256", type=str, default=None)
    p_eval.add_argument("--output", type=Path, default=None)
    p_eval.add_argument("--benchmark", action="store_true")

    args = parser.parse_args()

    import torch
    from sentence_transformers import SentenceTransformer
    from model_config import MODEL_NAME, MODEL_REVISION

    model = SentenceTransformer(MODEL_NAME, revision=MODEL_REVISION, device="cpu")
    env = {
        "model_name": MODEL_NAME,
        "model_revision": MODEL_REVISION,
        "embedding_dimension": int(model.get_embedding_dimension()),
        "device": "cpu",
        "python_version": platform.python_version(),
        "torch_version": torch.__version__,
        "platform": f"{platform.system()} {platform.machine()}",
    }

    if args.mode == "dev":
        ds_hash = sha256_file(args.dataset)
        data = load_dataset(args.dataset, exclude_exploratory=True)
        rows, stats = precompute_signals(data, model)
        grid = build_candidate_grid()
        results = [evaluate_config(rows, cfg)[0] for cfg in grid]

        def show_top(label: str, items: list[dict], limit: int = 8):
            print(f"\n=== {label} ===")
            print(f"{'name':28s} {'cor':>3} {'iA':>2} {'fU':>2} {'cF':>2} {'uF':>2} {'prec':>6} {'rec':>6} {'acc':>6} {'cov':>6} {'faR':>6} {'errR':>6}")
            for m in items[:limit]:
                print(
                    f"{m['name']:28s} {m['correct']:3d} {m['incorrect_answerable']:2d} {m['false_accept_unanswerable']:2d} "
                    f"{m['correct_fallback']:2d} {m['unnecessary_fallback']:2d} "
                    f"{m['answer_precision']:6.3f} {m['answerable_recall']:6.3f} {m['overall_decision_accuracy']:6.3f} "
                    f"{m['answer_coverage']:6.3f} {m['false_accept_rate_unanswerable']:6.3f} {m['incorrect_answer_rate_all']:6.3f}"
                )

        print(f"Dev dataset: {args.dataset} (sha256={ds_hash[:16]}..., n={len(rows)})")
        print(f"Q+A truncation stats: {stats}")
        for grp in ("A", "B", "C", "D", "E"):
            sub_res = [m for m in results if m["config"]["group"] == grp]
            # Rank by: meet prec>=0.90 first, then highest recall, then lowest errR.
            ranked = sorted(
                sub_res,
                key=lambda m: (
                    m["answer_precision"] >= 0.90,
                    m["incorrect_answer_rate_all"] < 0.05,
                    m["overall_decision_accuracy"],
                    m["answerable_recall"],
                    -m["incorrect_answer_rate_all"],
                ),
                reverse=True,
            )
            show_top(f"Experiment {grp} (top 8)", ranked, 8)
            if grp == "A":
                show_top("Experiment A (all thresholds)", sub_res, len(sub_res))

        # Best overall meeting rec>=0.70 prioritized by precision then accuracy.
        feasible = [m for m in results if m["answerable_recall"] >= 0.70]
        best_overall = sorted(
            feasible,
            key=lambda m: (m["answer_precision"], -m["incorrect_answer_rate_all"], m["overall_decision_accuracy"], m["answerable_recall"]),
            reverse=True,
        )
        show_top("Top 12 overall with recall >= 0.70", best_overall, 12)

        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps({
                "environment": env,
                "dataset_sha256": ds_hash,
                "stats": stats,
                "total_candidates_evaluated": len(results),
                "results": results,
            }, indent=2) + "\n", encoding="utf-8")

    elif args.mode == "eval-frozen":
        ds_hash = sha256_file(args.dataset)
        if args.expected_sha256 and ds_hash != args.expected_sha256:
            raise SystemExit(f"Dataset SHA-256 mismatch! expected={args.expected_sha256} actual={ds_hash}")
        candidate = json.loads(args.candidate_json)
        baseline = {"name": "baseline_prod_0.400", "group": "A", "kind": "sem_q", "min_sim": 0.4, "min_margin": 0.0}
        data = load_dataset(args.dataset, exclude_exploratory=True)
        rows, stats = precompute_signals(data, model)

        base_m, base_d = evaluate_config(rows, baseline)
        cand_m, cand_d = evaluate_config(rows, candidate)
        # Also report A-baseline at 0.425 and 0.450 for transparent threshold-only comparison.
        thr_refs = [
            evaluate_config(rows, {"name": f"ref_thr_{t:.3f}", "group": "A", "kind": "sem_q", "min_sim": t, "min_margin": 0.0})[0]
            for t in (0.425, 0.45, 0.475, 0.50)
        ]

        # Diff wins and regressions between baseline and frozen candidate.
        wins, regressions = [], []
        for b, c in zip(base_d, cand_d):
            b_ok = b["outcome"] in ("correct", "correct_fallback")
            c_ok = c["outcome"] in ("correct", "correct_fallback")
            if not b_ok and c_ok:
                wins.append({"id": b["id"], "category": b["category"], "expected": b["expected"],
                             "base": f"{b['predicted']} ({b['score']})", "cand": f"{c['predicted']} ({c['score']}, m={c['margin']})",
                             "query": b["query"]})
            elif b_ok and not c_ok:
                regressions.append({"id": b["id"], "category": b["category"], "expected": b["expected"],
                                    "base": f"{b['predicted']} ({b['score']})", "cand": f"{c['predicted']} ({c['score']}, m={c['margin']})",
                                    "query": b["query"]})

        payload = {
            "environment": env,
            "dataset_sha256": ds_hash,
            "stats": stats,
            "frozen_candidate": candidate,
            "baseline_metrics": base_m,
            "threshold_references": thr_refs,
            "candidate_metrics": cand_m,
            "baseline_by_project": group_eval(base_d, "project"),
            "candidate_by_project": group_eval(cand_d, "project"),
            "baseline_by_category": group_eval(base_d, "category"),
            "candidate_by_category": group_eval(cand_d, "category"),
            "wins": wins,
            "regressions": regressions,
            "baseline_failures": [d for d in base_d if d["outcome"] not in ("correct", "correct_fallback")],
            "candidate_failures": [d for d in cand_d if d["outcome"] not in ("correct", "correct_fallback")],
        }
        if args.benchmark:
            payload["latency_benchmark"] = run_latency_benchmark(model)

        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

        print(f"Fresh dataset SHA-256: {ds_hash}")
        print(f"Baseline:  {json.dumps({k: base_m[k] for k in ('correct','incorrect_answerable','false_accept_unanswerable','correct_fallback','unnecessary_fallback','answer_precision','answerable_recall','overall_decision_accuracy','answer_coverage','false_accept_rate_unanswerable','incorrect_answer_rate_all')})}")
        print(f"Candidate: {json.dumps({k: cand_m[k] for k in ('correct','incorrect_answerable','false_accept_unanswerable','correct_fallback','unnecessary_fallback','answer_precision','answerable_recall','overall_decision_accuracy','answer_coverage','false_accept_rate_unanswerable','incorrect_answer_rate_all')})}")
        print(f"Wins: {len(wins)} | Regressions: {len(regressions)}")
        for r in thr_refs:
            print(f"  {r['name']}: prec={r['answer_precision']} rec={r['answerable_recall']} acc={r['overall_decision_accuracy']} errR={r['incorrect_answer_rate_all']} faR={r['false_accept_rate_unanswerable']}")
        if args.benchmark:
            print("\n=== Latency benchmark (local CPU) ===")
            for row in payload["latency_benchmark"]:
                print(row)


if __name__ == "__main__":
    main()
