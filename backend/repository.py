"""MongoDB operations used by the project and FAQ endpoints and semantic search."""

from bson import ObjectId


def project_exists(projects, project_id):
    return projects.find_one({"_id": project_id}, {"_id": 1}) is not None


def list_projects(projects):
    return list(projects.find({}, {"name": 1}).sort([("name", 1), ("_id", 1)]))


def create_project(projects, name):
    project = {"_id": str(ObjectId()), "name": name}
    projects.insert_one(project)
    return project


def list_faqs(faqs, project_id):
    return list(faqs.find({"project_id": project_id}))


def searchable_faqs(faqs, project_id):
    # Legacy FAQs without a publication flag were published before drafts existed.
    query = {"project_id": project_id, "published": {"$ne": False}}
    return list(faqs.find(query, {"_id": 0}))


def add_faq(faqs, project_id, question, answer):
    faqs.insert_one({
        "project_id": project_id, "question": question, "answer": answer, "published": False,
    })


def update_faq(faqs, project_id, faq_id, fields):
    result = faqs.update_one({"_id": faq_id, "project_id": project_id}, {"$set": fields})
    return result.matched_count > 0


def delete_faq(faqs, project_id, faq_id):
    result = faqs.delete_one({"_id": faq_id, "project_id": project_id})
    return result.deleted_count > 0
