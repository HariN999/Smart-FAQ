"""Verify per-query parity between production chatbot.match_best_faq and Stage 4.1 candidate.

Usage (from repository root with INTELLIFAQ_TEST_MONGO_URI pointing to a disposable MongoDB):
  HF_HUB_OFFLINE=1 INTELLIFAQ_TEST_MONGO_URI=mongodb://127.0.0.1:27017 python backend/verify_retrieval_parity.py
"""
import os
from pathlib import Path
import sys
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import chatbot
from experiment_retrieval_stage41 import evaluate_config, load_dataset, precompute_signals
from model_config import MIN_CONFIDENCE_MARGIN, MIN_SIMILARITY

DATASETS = (
    ("Stage 4", BACKEND_DIR / "tests/retrieval_eval_dataset.json", 208),
    ("Stage 4.1 fresh", BACKEND_DIR / "tests/retrieval_eval_fresh_v2.json", 132),
)


def main():
    mongo_uri = os.environ["INTELLIFAQ_TEST_MONGO_URI"]
    cfg = {
        "name": "production_qa_v1",
        "group": "E",
        "kind": "sem_qa",
        "min_sim": MIN_SIMILARITY,
        "min_margin": MIN_CONFIDENCE_MARGIN,
    }
    with MongoClient(mongo_uri, serverSelectionTimeoutMS=3000) as client:
        for label, path, expected_count in DATASETS:
            ds = load_dataset(path, exclude_exploratory=True)
            assert len(ds["queries"]) == expected_count, (label, len(ds["queries"]), expected_count)
            rows, _ = precompute_signals(ds, chatbot.model)
            exp_metrics, exp_details = evaluate_config(rows, cfg)
            exp_map = {d["id"]: d for d in exp_details}

            db = client["intellifaq_parity_" + uuid4().hex]
            try:
                for faq in ds["faqs"]:
                    db.faqs.insert_one({
                        "_id": faq["id"], "project_id": faq["project"],
                        "question": faq["question"], "answer": faq["answer"],
                        "published": faq["published"],
                    })
                mismatches = []
                draft_leaks = 0
                cross_project_leaks = 0
                with patch.object(chatbot, "faq_collection", db.faqs):
                    for q in ds["queries"]:
                        faq, score = chatbot.match_best_faq(q["query"], q["project"], persist_embeddings=True)
                        pred = faq["_id"] if faq is not None else "fallback"
                        if faq is not None:
                            stored = db.faqs.find_one({"_id": faq["_id"]}, {"published": 1, "project_id": 1})
                            if not stored.get("published", True):
                                draft_leaks += 1
                            if stored["project_id"] != q["project"]:
                                cross_project_leaks += 1
                        ed = exp_map[q["id"]]
                        if pred != ed["predicted"] or score != ed["score"]:
                            mismatches.append((q["id"], pred, score, ed["predicted"], ed["score"]))
                print(
                    f"{label}: checked={expected_count} mismatches={len(mismatches)} "
                    f"draft_leaks={draft_leaks} cross_project_leaks={cross_project_leaks} "
                    f"prec={exp_metrics['answer_precision']} rec={exp_metrics['answerable_recall']} "
                    f"acc={exp_metrics['overall_decision_accuracy']} errR={exp_metrics['incorrect_answer_rate_all']}"
                )
                if mismatches or draft_leaks or cross_project_leaks:
                    raise SystemExit(f"Parity check failed for {label}: {mismatches[:5]}")
            finally:
                client.drop_database(db.name)


if __name__ == "__main__":
    main()
