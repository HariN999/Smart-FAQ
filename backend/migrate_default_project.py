"""Initialize database indexes and optionally migrate legacy unscoped FAQs."""
import argparse

DEFAULT_PROJECT_ID = "default"
FAQ_PROJECT_INDEX = "project_id_1_published_1"
INBOX_PROJECT_INDEX = "project_id_1_count_-1_received_at_-1_generation_1"


def ensure_indexes(db):
    db.faqs.create_index([("project_id", 1), ("published", 1)])
    db.unanswered_questions.create_index([
        ("project_id", 1), ("count", -1), ("received_at", -1), ("generation", 1),
    ])


def migrate_default_project(db):
    ensure_indexes(db)
    if not db.faqs.count_documents({"project_id": {"$exists": False}}, limit=1):
        return 0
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


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--indexes-only",
        action="store_true",
        help="Create required database indexes without migrating or creating any project.",
    )
    args = parser.parse_args(argv)
    from database import db

    if args.indexes_only:
        ensure_indexes(db)
        print("Ensured database indexes without creating projects.")
        return
    count = migrate_default_project(db)
    print(f"Assigned {count} FAQs to the default project.")


if __name__ == "__main__":
    main()
