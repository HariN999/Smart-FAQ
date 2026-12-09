"""Assign legacy FAQs to the default project. Run from the backend directory."""

DEFAULT_PROJECT_ID = "default"


def migrate_default_project(db):
    db.projects.update_one(
        {"_id": DEFAULT_PROJECT_ID},
        {"$setOnInsert": {"name": "Default project"}},
        upsert=True,
    )
    result = db.faqs.update_many(
        {"project_id": {"$exists": False}},
        {"$set": {"project_id": DEFAULT_PROJECT_ID}},
    )
    db.faqs.create_index([("project_id", 1), ("published", 1)])
    db.unanswered_questions.create_index([
        ("project_id", 1), ("count", -1), ("received_at", -1), ("generation", 1),
    ])
    return result.modified_count


if __name__ == "__main__":
    from database import db

    count = migrate_default_project(db)
    print(f"Assigned {count} FAQs to the default project.")
