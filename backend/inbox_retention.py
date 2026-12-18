"""Explicit, project-scoped retention for managed inbox groups."""
from datetime import timedelta


def cleanup(collection, project_id, now, open_days=90, reviewed_days=30, apply=False):
    if not project_id or open_days < 1 or reviewed_days < 1 or now.tzinfo is None:
        raise ValueError("A project, positive retention days and an aware time are required")
    # Legacy rows and reviews without a reliable review timestamp stay untouched.
    base = {"project_id": project_id, "generation": {"$exists": True},
            "pending_draft": {"$exists": False}, "legacy_loaded": {"$ne": True}}
    queries = {
        "open": {**base, "count": {"$gt": 0}, "received_at": {"$lt": now - timedelta(days=open_days)}},
        "reviewed": {**base, "count": 0, "reviewed_at": {"$lt": now - timedelta(days=reviewed_days)}},
    }
    return {
        kind: (collection.delete_many(query).deleted_count if apply else collection.count_documents(query))
        for kind, query in queries.items()
    }
