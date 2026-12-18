"""Project-scoped unanswered question groups and retryable review operations."""
from datetime import datetime, timezone
from itertools import groupby

from bson import ObjectId
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError


def normalized(question):
    return " ".join(question.casefold().split()).rstrip("? ")


def group_key(project_id, question):
    return {"project": project_id, "question": normalized(question)}


def record(collection, project_id, question, received_at):
    key = group_key(project_id, question)
    update = {
        "$setOnInsert": {"project_id": project_id, "generation": ObjectId(), "question": question.strip()},
        "$inc": {"count": 1},
        "$max": {"received_at": received_at},
        "$unset": {"last_generation": "", "last_decision": "", "reviewed_at": ""},
    }
    collection.update_one({"_id": key}, update, upsert=True)


def import_legacy(collection, project_id):
    # Old versions appended one document per fallback. New writes use group
    # documents, so the historical inputs stay immutable during this conversion.
    legacy = collection.find({"project_id": project_id, "generation": {"$exists": False},
                              "imported": {"$ne": True}})
    rows = sorted(legacy, key=lambda row: normalized(row["question"]))
    for key, matches in groupby(rows, key=lambda row: normalized(row["question"])):
        batch = list(matches)
        newest = max(batch, key=lambda row: row["received_at"])
        group_id = {"project": project_id, "question": key}
        selector = {"_id": group_id, "legacy_loaded": {"$ne": True}}
        update = {
            "$setOnInsert": {"project_id": project_id, "generation": ObjectId(),
                             "question": newest["question"].strip()},
            "$set": {"legacy_loaded": True},
            "$inc": {"count": len(batch)},
            "$max": {"received_at": newest["received_at"]},
        }
        try:
            collection.update_one(selector, update, upsert=True)
        except DuplicateKeyError:
            # A concurrent submission or import already inserted the group.
            # The guarded update also covers a crash before marking the old rows.
            collection.update_one(selector, update)
        collection.update_many({"_id": {"$in": [row["_id"] for row in batch]}},
                               {"$set": {"imported": True}})


def open_groups(collection, project_id):
    import_legacy(collection, project_id)
    rows = collection.find({"project_id": project_id, "count": {"$gt": 0}}).sort(
        [("count", -1), ("received_at", -1), ("generation", 1)])
    return [{"id": str(row["generation"]), "question": row["question"], "count": row["count"],
             "received_at": row["received_at"].replace(tzinfo=timezone.utc),
             "pending_draft": row.get("pending_draft")} for row in rows]


def review(collection, faqs, project_id, generation, decision):
    if not ObjectId.is_valid(generation):
        raise HTTPException(404, "Question group not found")
    generation = ObjectId(generation)
    current = {"project_id": project_id, "generation": generation, "count": {"$gt": 0}}
    # Guard the final write against submissions arriving during review.
    snapshot = collection.find_one(current, {"count": 1})
    current["count"] = snapshot["count"] if snapshot else -1
    action = decision["action"]
    if action == "link":
        faq_id = decision["faq_id"]
        if not ObjectId.is_valid(faq_id) or not faqs.find_one(
            {"project_id": project_id, "_id": ObjectId(faq_id)}, {"_id": 1}
        ):
            raise HTTPException(404, "FAQ not found in this project")

    if action == "draft":
        # Reserve this generation before writing the FAQ. On standalone MongoDB,
        # a retry can finish either write after interruption without a transaction.
        reservation = collection.update_one(
            {**current, "$or": [{"pending_draft": None}, {"pending_draft": decision}]},
            {"$set": {"pending_draft": decision}})
        if reservation.matched_count:
            try:
                faqs.update_one({"_id": generation, "project_id": project_id},
                                {"$setOnInsert": {"question": decision["question"], "answer": decision["answer"],
                                                  "published": False}}, upsert=True)
            except DuplicateKeyError:
                # Concurrent retries can race on the same deterministic draft ID.
                if not faqs.find_one({"_id": generation, "project_id": project_id}, {"_id": 1}):
                    raise
        current["pending_draft"] = decision
    else:
        current["pending_draft"] = None

    result = collection.update_one(current, {
        "$set": {"count": 0, "generation": ObjectId(), "last_generation": generation,
                 "last_decision": decision, "reviewed_at": datetime.now(timezone.utc)},
        "$unset": {"pending_draft": ""}})
    if result.matched_count or collection.find_one(
        {"project_id": project_id, "last_generation": generation, "last_decision": decision}, {"_id": 1}
    ):
        return {"message": "Question reviewed"}
    if collection.find_one({"project_id": project_id, "generation": generation}, {"_id": 1}):
        raise HTTPException(409, "Question changed or a draft save is in progress. Refresh and retry.")
    raise HTTPException(404, "Question group no longer open")
