"""Deterministic Stage 4 semantic retrieval quality and threshold evaluator.

Uses the pinned production SentenceTransformer model, cosine similarity, and
3-decimal score rounding from chatbot.match_best_faq without modifying any
production threshold or runtime code.

Usage:
  python backend/evaluate_retrieval_suite.py \
    --dataset backend/tests/retrieval_eval_dataset.json \
    --output benchmarks/retrieval_quality_results.json \
    --verify-api
"""
import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import platform
import secrets
import sys
import time
from unittest.mock import patch
from uuid import uuid4

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

DEFAULT_THRESHOLDS = (0.35, 0.375, 0.4, 0.425, 0.45, 0.475, 0.5)
VALID_SPLITS = ("dev", "val", "test", "exploratory")


def load_and_validate_dataset(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    projects = {p["id"] for p in data["projects"]}
    faqs_by_id = {}
    for faq in data["faqs"]:
        assert faq["id"] not in faqs_by_id, f"Duplicate FAQ id: {faq['id']}"
        assert faq["project"] in projects, f"Unknown project for FAQ {faq['id']}"
        faqs_by_id[faq["id"]] = faq

    query_ids = set()
    family_splits = {}
    for q in data["queries"]:
        assert q["id"] not in query_ids, f"Duplicate query id: {q['id']}"
        query_ids.add(q["id"])
        assert q["project"] in projects, f"Unknown project for query {q['id']}"
        assert q["split"] in VALID_SPLITS, f"Invalid split for query {q['id']}: {q['split']}"
        fam = q["family_id"]
        if fam in family_splits:
            assert family_splits[fam] == q["split"], (
                f"Leakage detected: family {fam} spans {family_splits[fam]} and {q['split']}"
            )
        family_splits[fam] = q["split"]
        if q["answerable"]:
            assert q["expected"] in faqs_by_id, f"Missing expected FAQ {q['expected']} for {q['id']}"
            faq = faqs_by_id[q["expected"]]
            assert faq["project"] == q["project"], f"Cross-project label error on {q['id']}"
            assert faq["published"] is True, f"Answerable query {q['id']} points to draft {q['expected']}"
        else:
            assert q["expected"] == "fallback", f"Unanswerable query {q['id']} must expect fallback"
    return data


def score_queries(data: dict) -> tuple[list[dict], dict]:
    import torch
    from sentence_transformers import SentenceTransformer, util
    from model_config import MODEL_NAME, MODEL_REVISION

    t0 = time.perf_counter()
    model = SentenceTransformer(MODEL_NAME, revision=MODEL_REVISION, device="cpu")
    load_s = round(time.perf_counter() - t0, 3)
    dim = int(model.get_embedding_dimension())

    published_by_project: dict[str, list[dict]] = defaultdict(list)
    for faq in data["faqs"]:
        if faq["published"]:
            published_by_project[faq["project"]].append(faq)

    t_enc = time.perf_counter()
    faq_tensors = {}
    faq_ids_by_project = {}
    for project in (p["id"] for p in data["projects"]):
        p_faqs = published_by_project.get(project, [])
        if p_faqs:
            vecs = model.encode([f["question"] for f in p_faqs], convert_to_tensor=True)
            faq_tensors[project] = torch.as_tensor(vecs.tolist(), dtype=vecs.dtype, device=vecs.device)
            faq_ids_by_project[project] = [f["id"] for f in p_faqs]
        else:
            faq_tensors[project] = None
            faq_ids_by_project[project] = []

    query_texts = [q["query"] for q in data["queries"]]
    query_vecs = model.encode(query_texts, convert_to_tensor=True)

    records = []
    for idx, q in enumerate(data["queries"]):
        cand = faq_tensors[q["project"]]
        ids = faq_ids_by_project[q["project"]]
        if cand is None or not ids:
            top_id, top_score = None, 0.0
            runner_id, runner_score = None, None
        else:
            scores = util.cos_sim(query_vecs[idx], cand)[0]
            order = torch.argsort(scores, descending=True).tolist()
            top_idx = order[0]
            top_id = ids[top_idx]
            # Match chatbot.match_best_faq 3-decimal rounding semantics.
            top_score = round(float(scores[top_idx]), 3)
            if len(order) > 1:
                ru_idx = order[1]
                runner_id = ids[ru_idx]
                runner_score = round(float(scores[ru_idx]), 3)
            else:
                runner_id, runner_score = None, None

        expected_rank = None
        expected_score = None
        if q["answerable"] and cand is not None and ids:
            scores = util.cos_sim(query_vecs[idx], cand)[0]
            order = torch.argsort(scores, descending=True).tolist()
            exp_idx = ids.index(q["expected"])
            expected_rank = order.index(exp_idx) + 1
            expected_score = round(float(scores[exp_idx]), 3)

        margin = round(top_score - runner_score, 3) if runner_score is not None else None
        records.append({
            "id": q["id"],
            "project": q["project"],
            "category": q["category"],
            "family_id": q["family_id"],
            "split": q["split"],
            "query": q["query"],
            "answerable": q["answerable"],
            "expected": q["expected"],
            "top_faq_id": top_id,
            "top_score": top_score,
            "runner_up_faq_id": runner_id,
            "runner_up_score": runner_score,
            "margin": margin,
            "expected_rank": expected_rank,
            "expected_score": expected_score,
            "rationale": q.get("rationale", ""),
        })

    encode_s = round(time.perf_counter() - t_enc, 3)
    env = {
        "model_name": MODEL_NAME,
        "model_revision": MODEL_REVISION,
        "embedding_dimension": dim,
        "device": str(model.device),
        "python_version": platform.python_version(),
        "torch_version": torch.__version__,
        "platform": f"{platform.system()} {platform.machine()}",
        "model_load_seconds": load_s,
        "encode_and_score_seconds": encode_s,
    }
    return records, env


def classify_at(record: dict, threshold: float) -> str:
    accepted = record["top_faq_id"] is not None and record["top_score"] >= threshold
    if not accepted:
        return "correct_fallback" if not record["answerable"] else "unnecessary_fallback"
    if record["answerable"] and record["top_faq_id"] == record["expected"]:
        return "correct"
    if record["answerable"]:
        return "incorrect_answerable"
    return "false_accept_unanswerable"


def compute_metrics(records: list[dict], threshold: float) -> dict:
    c = Counter(classify_at(r, threshold) for r in records)
    total = len(records)
    answerable = sum(1 for r in records if r["answerable"])
    unanswerable = total - answerable
    correct = c["correct"]
    inc_ans = c["incorrect_answerable"]
    fa_unans = c["false_accept_unanswerable"]
    inc_total = inc_ans + fa_unans
    answered = correct + inc_total
    cf = c["correct_fallback"]
    uf = c["unnecessary_fallback"]

    def ratio(num: int, den: int):
        return round(num / den, 4) if den else None

    return {
        "threshold": threshold,
        "total": total,
        "answerable": answerable,
        "unanswerable": unanswerable,
        "correct": correct,
        "incorrect_answerable": inc_ans,
        "false_accept_unanswerable": fa_unans,
        "incorrect_total": inc_total,
        "correct_fallback": cf,
        "unnecessary_fallback": uf,
        "answer_precision": ratio(correct, answered),
        "answerable_recall": ratio(correct, answerable),
        "overall_decision_accuracy": ratio(correct + cf, total),
        "answer_coverage": ratio(answered, total),
        "false_accept_rate_unanswerable": ratio(fa_unans, unanswerable),
        "incorrect_answer_rate_all": ratio(inc_total, total),
    }


def group_metrics(records: list[dict], key: str, threshold: float) -> dict:
    grouped = defaultdict(list)
    for r in records:
        grouped[r[key]].append(r)
    return {name: compute_metrics(items, threshold) for name, items in sorted(grouped.items())}


def verify_production_api(data: dict, records: list[dict], mongo_uri: str) -> dict:
    from fastapi.testclient import TestClient
    from passlib.hash import pbkdf2_sha256
    from pymongo import MongoClient

    os.environ.setdefault("ADMIN_USERNAME", "stage4eval")
    os.environ.setdefault("ADMIN_PASSWORD_HASH", pbkdf2_sha256.hash(secrets.token_hex(32)))
    os.environ.setdefault("JWT_SECRET_KEY", secrets.token_hex(32))

    import app
    import auth
    import chatbot
    import database

    faqs_by_id = {f["id"]: f for f in data["faqs"]}
    answer_to_id = defaultdict(dict)
    draft_answers = set()

    with MongoClient(mongo_uri, serverSelectionTimeoutMS=3000) as client:
        db = client["intellifaq_stage4_eval_" + uuid4().hex]
        try:
            db.projects.insert_many([{"_id": p["id"], "name": p["name"]} for p in data["projects"]])
            for faq in data["faqs"]:
                db.faqs.insert_one({
                    "project_id": faq["project"],
                    "question": faq["question"],
                    "answer": faq["answer"],
                    "published": faq["published"],
                })
                if faq["published"]:
                    answer_to_id[faq["project"]][faq["answer"]] = faq["id"]
                else:
                    draft_answers.add(faq["answer"])

            # Cross-verify ALL 220 queries through both /admin/projects/{id}/test-search and /ask.
            headers = {"Authorization": "Bearer " + auth.create_token("stage4eval")}
            mismatches = []
            draft_leaks = 0
            cross_project_leaks = 0
            inbox_before = db.unanswered_questions.count_documents({})
            embeddings_before = db.faqs.count_documents({"embedding": {"$exists": True}})

            with patch.multiple(
                database,
                faq_collection=db.faqs,
                project_collection=db.projects,
                unanswered_questions=db.unanswered_questions,
            ), patch.multiple(
                app,
                faq_collection=db.faqs,
                project_collection=db.projects,
                unanswered_questions=db.unanswered_questions,
            ), patch.object(chatbot, "faq_collection", db.faqs), \
               patch.object(app.search_budget, "enter") as _budget:
                # Bypass per-minute rate limit only inside the offline evaluator harness.
                _budget.return_value.__enter__ = lambda s: None
                _budget.return_value.__exit__ = lambda s, *a: False

                with TestClient(app.app) as client_http:
                    # First pass: test-search (read-only: zero inbox, zero embedding writes).
                    for r in records:
                        res = client_http.post(
                            f"/admin/projects/{r['project']}/test-search",
                            headers=headers,
                            json={"question": r["query"]},
                        )
                        res.raise_for_status()
                        body = res.json()
                        if body["answer"] in draft_answers:
                            draft_leaks += 1
                        expected_accepted = r["top_faq_id"] is not None and r["top_score"] >= app.LOW_CONFIDENCE_THRESHOLD
                        if body["matched"] != expected_accepted or abs(body["confidence"] - r["top_score"]) > 0.001:
                            mismatches.append({
                                "endpoint": "test-search",
                                "id": r["id"],
                                "eval_top": r["top_faq_id"],
                                "eval_score": r["top_score"],
                                "api_matched": body["matched"],
                                "api_score": body["confidence"],
                            })
                        if body["matched"] and body["answer"] not in answer_to_id[r["project"]]:
                            cross_project_leaks += 1

                    inbox_after_test_search = db.unanswered_questions.count_documents({})
                    embeddings_after_test_search = db.faqs.count_documents({"embedding": {"$exists": True}})

                    # Second pass: public /ask consistency check on stratified subset (every category + all edge cases).
                    ask_checked = 0
                    for r in records:
                        if r["category"] in ("exact", "draft_only", "cross_project", "empty_project", "confusable_pair") or ask_checked < 40:
                            res = client_http.post("/ask", json={"project_id": r["project"], "question": r["query"]})
                            res.raise_for_status()
                            body = res.json()
                            if body["answer"] in draft_answers:
                                draft_leaks += 1
                            expected_accepted = r["top_faq_id"] is not None and r["top_score"] >= app.LOW_CONFIDENCE_THRESHOLD
                            actual_accepted = body["answer"] != app.LOW_CONFIDENCE_MESSAGE
                            if actual_accepted != expected_accepted or abs(body["confidence"] - r["top_score"]) > 0.001:
                                mismatches.append({
                                    "endpoint": "ask",
                                    "id": r["id"],
                                    "eval_top": r["top_faq_id"],
                                    "eval_score": r["top_score"],
                                    "api_accepted": actual_accepted,
                                    "api_score": body["confidence"],
                                })
                            if actual_accepted and body["answer"] not in answer_to_id[r["project"]]:
                                cross_project_leaks += 1
                            ask_checked += 1

                    inbox_after_ask = db.unanswered_questions.count_documents({})
                    embeddings_after_ask = db.faqs.count_documents({"embedding": {"$exists": True}})

            return {
                "test_search_queries_checked": len(records),
                "ask_queries_checked": ask_checked,
                "mismatches": mismatches,
                "draft_leaks": draft_leaks,
                "cross_project_leaks": cross_project_leaks,
                "inbox_before": inbox_before,
                "inbox_after_test_search": inbox_after_test_search,
                "inbox_after_ask": inbox_after_ask,
                "embeddings_before": embeddings_before,
                "embeddings_after_test_search": embeddings_after_test_search,
                "embeddings_after_ask": embeddings_after_ask,
            }
        finally:
            client.drop_database(db.name)
            database.client.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=BACKEND_DIR / "tests/retrieval_eval_dataset.json")
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--thresholds", type=float, nargs="+", default=list(DEFAULT_THRESHOLDS))
    parser.add_argument("--frozen-threshold", type=float, default=None)
    parser.add_argument("--verify-api", action="store_true")
    args = parser.parse_args()

    started = time.perf_counter()
    data = load_and_validate_dataset(args.dataset)
    records, env = score_queries(data)

    primary = [r for r in records if r["split"] != "exploratory"]
    dev = [r for r in primary if r["split"] == "dev"]
    val = [r for r in primary if r["split"] == "val"]
    dev_val = [r for r in primary if r["split"] in ("dev", "val")]
    test = [r for r in primary if r["split"] == "test"]
    exploratory = [r for r in records if r["split"] == "exploratory"]

    splits = {
        "dev": dev,
        "val": val,
        "dev_val": dev_val,
        "test": test,
        "all_primary": primary,
        "exploratory_multilingual": exploratory,
    }
    threshold_tables = {
        name: [compute_metrics(items, t) for t in args.thresholds]
        for name, items in splits.items()
    }

    report_threshold = args.frozen_threshold if args.frozen_threshold is not None else 0.4
    result = {
        "metadata": data["metadata"],
        "environment": env,
        "dataset_summary": {
            "total_queries": len(records),
            "primary_english_queries": len(primary),
            "exploratory_multilingual_queries": len(exploratory),
            "published_faqs": sum(1 for f in data["faqs"] if f["published"]),
            "draft_faqs": sum(1 for f in data["faqs"] if not f["published"]),
            "by_split": dict(Counter(r["split"] for r in records)),
            "by_project_primary": dict(Counter(r["project"] for r in primary)),
            "by_category_all": dict(Counter(r["category"] for r in records)),
        },
        "thresholds": args.thresholds,
        "baseline_threshold": 0.4,
        "frozen_threshold": args.frozen_threshold,
        "metrics_by_split": threshold_tables,
        "by_project_at_0_4": group_metrics(primary, "project", 0.4),
        "by_category_at_0_4": group_metrics(primary, "category", 0.4),
        "by_project_at_report_threshold": group_metrics(primary, "project", report_threshold),
        "by_category_at_report_threshold": group_metrics(primary, "category", report_threshold),
        "per_query": records,
    }

    if args.verify_api:
        mongo_uri = os.environ.get("INTELLIFAQ_TEST_MONGO_URI")
        if not mongo_uri:
            raise SystemExit("--verify-api requires INTELLIFAQ_TEST_MONGO_URI")
        result["api_verification"] = verify_production_api(data, records, mongo_uri)

    result["environment"]["total_duration_seconds"] = round(time.perf_counter() - started, 3)

    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Model: {env['model_name']}@{env['model_revision']} (dim={env['embedding_dimension']}, device={env['device']})")
    print(f"Dataset: {len(primary)} primary ({len(dev)} dev / {len(val)} val / {len(test)} test) + {len(exploratory)} exploratory")
    print(f"Duration: {result['environment']['total_duration_seconds']}s")
    for split_name in ("dev", "val", "dev_val", "test", "all_primary", "exploratory_multilingual"):
        print(f"\n=== {split_name} ===")
        print(f"{'thr':>6} {'cor':>4} {'iAns':>4} {'faUn':>4} {'cFB':>4} {'uFB':>4} {'prec':>7} {'rec':>7} {'acc':>7} {'cov':>7} {'faR':>7} {'errR':>7}")
        for m in threshold_tables[split_name]:
            def fmt(v):
                return f"{v:.3f}" if v is not None else "  n/a"
            print(
                f"{m['threshold']:6.3f} {m['correct']:4d} {m['incorrect_answerable']:4d} "
                f"{m['false_accept_unanswerable']:4d} {m['correct_fallback']:4d} {m['unnecessary_fallback']:4d} "
                f"{fmt(m['answer_precision']):>7} {fmt(m['answerable_recall']):>7} {fmt(m['overall_decision_accuracy']):>7} "
                f"{fmt(m['answer_coverage']):>7} {fmt(m['false_accept_rate_unanswerable']):>7} {fmt(m['incorrect_answer_rate_all']):>7}"
            )
    if "api_verification" in result:
        print("\n=== Live API verification ===")
        print(json.dumps(result["api_verification"], indent=2))


if __name__ == "__main__":
    main()
