"""MongoDB operations used by the project and FAQ endpoints and semantic search."""

from bson import ObjectId
from pymongo import UpdateOne


def project_exists(projects, project_id):
    return projects.find_one({"_id": project_id}, {"_id": 1}) is not None


def list_projects(projects):
    return list(projects.find({}, {"name": 1}).sort([("name", 1), ("_id", 1)]))


def create_project(projects, name):
    project = {"_id": str(ObjectId()), "name": name}
    projects.insert_one(project)
    return project


def delete_project(projects, faqs, unanswered, project_id):
    """Delete a project's FAQs (with embeddings), unanswered questions, and project record.

    Children are deleted before the project document so that if a failure occurs
    mid-operation on a standalone MongoDB server, the project remains visible
    and deletion can be safely retried without leaving orphaned hidden data.
    """
    if not project_exists(projects, project_id):
        return None
    deleted_faqs = faqs.delete_many({"project_id": project_id}).deleted_count
    deleted_unanswered = unanswered.delete_many(
        {"$or": [{"project_id": project_id}, {"_id.project": project_id}]}
    ).deleted_count
    deleted_project = projects.delete_one({"_id": project_id}).deleted_count
    if deleted_project == 0:
        return None
    return {
        "project_id": project_id,
        "deleted_faqs": deleted_faqs,
        "deleted_unanswered_questions": deleted_unanswered,
    }


def list_faqs(faqs, project_id):
    return list(faqs.find({"project_id": project_id}, {"embedding": 0}))


def searchable_faqs(faqs, project_id):
    # Legacy FAQs without a publication flag were published before drafts existed.
    query = {"project_id": project_id, "$or": [{"published": True}, {"published": {"$exists": False}}]}
    return list(faqs.find(query, {"question": 1, "answer": 1, "embedding": 1}))


def store_embeddings(faqs, project_id, model_key, documents, vectors, *, embedding_format=None):
    writes = []
    for faq, vector in zip(documents, vectors, strict=True):
        # Guard against concurrent question/answer edits, unpublication, or deletion.
        selector = {
            "project_id": project_id,
            "_id": faq["_id"],
            "question": faq["question"],
            "answer": faq["answer"],
            "$or": [{"published": True}, {"published": {"$exists": False}}],
        }
        embedding = {
            "model": model_key,
            "question": faq["question"],
            "answer": faq["answer"],
            "vector": vector,
        }
        if embedding_format is not None:
            embedding["format"] = embedding_format
        writes.append(UpdateOne(selector, {"$set": {"embedding": embedding}}))
    faqs.bulk_write(writes, ordered=False)


def add_faq(faqs, project_id, question, answer):
    faqs.insert_one({
        "project_id": project_id, "question": question, "answer": answer, "published": False,
    })


def update_faq(faqs, project_id, faq_id, fields):
    update = {"$set": fields}
    if "question" in fields or "answer" in fields:
        # Invalidate atomically with the edit. Concurrent embedding writes also
        # match the original question and answer and cannot attach to a newer revision.
        update["$unset"] = {"embedding": ""}
    result = faqs.update_one({"_id": faq_id, "project_id": project_id}, update)
    return result.matched_count > 0


def delete_faq(faqs, project_id, faq_id):
    result = faqs.delete_one({"_id": faq_id, "project_id": project_id})
    return result.deleted_count > 0


def widget_settings(projects, project_id):
    project = projects.find_one({"_id": project_id}, {"widget_settings": 1})
    return None if project is None else project.get("widget_settings", {})


def save_widget_settings(projects, project_id, settings):
    return projects.update_one({"_id": project_id}, {"$set": {"widget_settings": settings}}).matched_count
