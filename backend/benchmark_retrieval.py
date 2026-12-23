"""Measure retrieval on synthetic FAQs in a disposable INTELLIFAQ_TEST_MONGO_URI database."""

import os
import platform
from math import ceil
from statistics import median
from time import perf_counter
from unittest.mock import patch
from uuid import uuid4

from pymongo import MongoClient

import chatbot
from migrate_default_project import migrate_default_project


REPEATS = 30
QUESTION = "How can I reset my account password?"


def measure(faqs, size):
    project = f"project-{size}"
    faqs.insert_many([
        {"project_id": project, "question": QUESTION, "answer": "Draft", "published": False},
        {"project_id": project, "question": QUESTION, "answer": project, "published": True},
    ] + [
        {"project_id": project, "question": f"Where can I find invoice number {i}?",
         "answer": f"Invoice {i}", "published": True}
        for i in range(1, size)
    ])

    def lookup():
        start = perf_counter()
        answer, score = chatbot.get_best_faq(QUESTION, project)
        elapsed_ms = (perf_counter() - start) * 1000
        if answer != project or score != 1.0:
            raise RuntimeError(f"Unexpected retrieval result for {project}")
        return elapsed_ms

    first = lookup()
    stored = faqs.count_documents({"project_id": project, "published": True,
                                   "embedding.model": chatbot.MODEL_KEY})
    if stored != size or faqs.count_documents({"published": False, "embedding": {"$exists": True}}):
        raise RuntimeError(f"Unexpected embedding coverage for {project}")
    warm = sorted(lookup() for _ in range(REPEATS))
    p95 = warm[ceil(0.95 * REPEATS) - 1]
    print(f"{size:5} {first:10.2f} {median(warm):10.2f} {p95:10.2f}")


def main():
    with MongoClient(os.environ["INTELLIFAQ_TEST_MONGO_URI"], serverSelectionTimeoutMS=3000) as client:
        db = client["intellifaq_benchmark_" + uuid4().hex]
        try:
            migrate_default_project(db)
            print(platform.system(), platform.machine(), platform.python_version(), chatbot.model.device)
            print(chatbot.MODEL_KEY)
            chatbot.model.encode("Warm up the encoder", convert_to_tensor=True)
            print(" FAQs   first_ms  median_ms     p95_ms")
            with patch.object(chatbot, "faq_collection", db.faqs):
                for size in (20, 100, 500):
                    measure(db.faqs, size)
        finally:
            client.drop_database(db.name)


if __name__ == "__main__":
    main()
