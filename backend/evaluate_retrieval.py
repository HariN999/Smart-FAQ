"""Run from backend/ with INTELLIFAQ_TEST_MONGO_URI pointing to a test server."""
import json
import os
import secrets
from collections import Counter
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from passlib.hash import pbkdf2_sha256
from pymongo import MongoClient


def outcome(expected, actual):
    if actual == "fallback":
        return "correct_fallback" if expected == actual else "unnecessary_fallback"
    return "correct" if expected == actual else "incorrect"


def evaluate(db):
    import app
    import chatbot

    data = json.loads((Path(__file__).parent / "tests/retrieval_cases.json").read_text(encoding="utf-8"))
    answers = {}
    for faq in data["faqs"]:
        project = faq["project"]
        answers.setdefault(project, {})[faq["answer"]] = faq["id"]
        db.faqs.insert_one({"project_id": project, "published": True,
                            "question": faq["question"], "answer": faq["answer"]})
    db.projects.insert_many([{"_id": name, "name": name} for name in answers])
    print(chatbot.MODEL_KEY, "default", app.LOW_CONFIDENCE_THRESHOLD)
    with TestClient(app.app) as client:
        for threshold in (0.4, 0.42, 0.425, 0.43, 0.45, 0.5, 0.6, 0.7):
            with patch.object(app, "LOW_CONFIDENCE_THRESHOLD", threshold):
                for project, mapping in answers.items():
                    counts = Counter(correct=0, incorrect=0, unnecessary_fallback=0, correct_fallback=0)
                    for case in data["cases"]:
                        if case["project"] != project:
                            continue
                        query = case["visitor_question"]
                        expected = case["expected"]
                        response = client.post("/ask", json={"project_id": project, "question": query})
                        response.raise_for_status()
                        result = response.json()
                        answer = result["answer"]
                        actual = "fallback" if answer == app.LOW_CONFIDENCE_MESSAGE else mapping[answer]
                        counts[outcome(expected, actual)] += 1
                        print(threshold, project, case["id"], expected, actual, result["confidence"])
                    print(threshold, project, dict(counts))
    telugu = next(case for case in data["cases"] if case["id"] == "Q03")
    best, score = chatbot.get_best_faq(telugu["visitor_question"], telugu["project"])
    print("Q03 top match", answers[telugu["project"]][best], score)
    print("Stored vectors", db.faqs.count_documents({"embedding": {"$exists": True}}))


if __name__ == "__main__":
    os.environ.update(ADMIN_USERNAME="evaluation", ADMIN_PASSWORD_HASH=pbkdf2_sha256.hash(secrets.token_hex(32)),
                      JWT_SECRET_KEY=secrets.token_hex(32))
    with MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000) as client:
        db = client["intellifaq_eval_" + uuid4().hex]
        import database

        try:
            with patch.multiple(database, faq_collection=db.faqs, project_collection=db.projects,
                                unanswered_questions=db.unanswered_questions):
                evaluate(db)
        finally:
            client.drop_database(db.name)
            database.client.close()
