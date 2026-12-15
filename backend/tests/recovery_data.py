"""Compose recovery drill. Run inside the smoke-test app against its disposable database."""
import sys
from datetime import datetime, timezone

from bson import json_util

import inbox
import repository
from database import db


def seed():
    project = repository.create_project(db.projects, "Second library")
    project_id = project["_id"]
    question = "When does the library open?"
    repository.add_faq(db.faqs, project_id, question, "The second library opens at noon.")
    faq = db.faqs.find_one({"project_id": project_id, "question": question})
    repository.update_faq(db.faqs, project_id, faq["_id"], {"published": True})
    repository.add_faq(db.faqs, project_id, "Holiday hours?", "Pending review")
    repository.save_widget_settings(db.projects, project_id, {"title": "Second library help"})
    for _ in range(2):
        inbox.record(db.unanswered_questions, project_id, "Can I borrow maps?", datetime.now(timezone.utc))
    return project_id


def snapshot():
    collections = {}
    for name in sorted(db.list_collection_names()):
        collection = db[name]
        collections[name] = {
            "documents": list(collection.find().sort("_id", 1)),
            "indexes": sorted(collection.list_indexes(), key=lambda index: index["name"]),
        }
    return json_util.dumps(collections, json_options=json_util.CANONICAL_JSON_OPTIONS)


if __name__ == "__main__":
    if sys.argv[1] == "seed":
        print(seed())
    elif sys.argv[1] == "snapshot":
        print(snapshot())
    else:
        raise SystemExit("Expected seed or snapshot")
