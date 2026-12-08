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
    return result.modified_count


if __name__ == "__main__":
    from database import db

    count = migrate_default_project(db)
    print(f"Assigned {count} FAQs to the default project.")
