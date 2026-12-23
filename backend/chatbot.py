"""Rank a project's published FAQ questions by cosine similarity."""

import logging
import math

import torch
from pymongo.errors import PyMongoError
from sentence_transformers import SentenceTransformer, util

from model_config import MODEL_NAME, MODEL_REVISION
from database import faq_collection
from repository import searchable_faqs, store_embeddings


MODEL_KEY = f"{MODEL_NAME}@{MODEL_REVISION}"
model = SentenceTransformer(MODEL_NAME, revision=MODEL_REVISION)


def load_faqs(project_id: str) -> list:
    return searchable_faqs(faq_collection, project_id)


def cached_vector(faq, dimension):
    entry = faq.get("embedding")
    if not isinstance(entry, dict) or entry.get("model") != MODEL_KEY:
        return None
    if entry.get("question") != faq["question"]:
        return None
    vector = entry.get("vector")
    if not isinstance(vector, list) or len(vector) != dimension:
        return None
    if not all(isinstance(x, float) and math.isfinite(x) for x in vector):
        return None
    return vector


def match_best_faq(
    user_question: str,
    project_id: str,
    *,
    persist_embeddings: bool = True,
) -> tuple[dict | None, float]:
    faqs = load_faqs(project_id)
    if not faqs:
        return None, 0.0

    dimension = model.get_sentence_embedding_dimension()
    vectors = [cached_vector(faq, dimension) for faq in faqs]
    missing = [index for index, vector in enumerate(vectors) if vector is None]
    if missing:
        documents = [faqs[index] for index in missing]
        questions = [faq["question"] for faq in documents]
        fresh = model.encode(questions, convert_to_tensor=True).tolist()
        for index, vector in zip(missing, fresh, strict=True):
            vectors[index] = vector
        if persist_embeddings:
            try:
                store_embeddings(faq_collection, project_id, MODEL_KEY, documents, fresh)
            except PyMongoError:
                logging.getLogger(__name__).warning("Could not persist FAQ embeddings")

    query = model.encode(user_question, convert_to_tensor=True)
    candidates = torch.as_tensor(vectors, dtype=query.dtype, device=query.device)
    scores = util.cos_sim(query, candidates)[0]
    best = scores.argmax().item()
    return faqs[best], round(float(scores[best]), 3)


def get_best_faq(user_question: str, project_id: str) -> tuple[str, float]:
    faq, score = match_best_faq(user_question, project_id, persist_embeddings=True)
    if faq is None:
        return "No FAQs available", 0.0
    return faq["answer"], score
