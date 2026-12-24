"""Rank a project's published FAQ question+answer pairs by cosine similarity."""

import logging
import math

import torch
from pymongo.errors import PyMongoError
from sentence_transformers import SentenceTransformer, util

from model_config import (
    EMBEDDING_FORMAT,
    LOW_CONFIDENCE_MESSAGE,
    MIN_CONFIDENCE_MARGIN,
    MIN_SIMILARITY,
    MODEL_NAME,
    MODEL_REVISION,
)
from database import faq_collection
from repository import searchable_faqs, store_embeddings


# Append format tag so both upgrades (old Q-only -> qa_v1) and rollbacks
# (qa_v1 -> old Q-only) automatically reject incompatible cached vectors.
MODEL_KEY = f"{MODEL_NAME}@{MODEL_REVISION}#{EMBEDDING_FORMAT}"
model = SentenceTransformer(MODEL_NAME, revision=MODEL_REVISION)


def embedding_text(faq: dict) -> str:
    return f"{faq['question']} {faq['answer']}"


def load_faqs(project_id: str) -> list:
    return searchable_faqs(faq_collection, project_id)


def cached_vector(faq, dimension):
    entry = faq.get("embedding")
    if not isinstance(entry, dict) or entry.get("model") != MODEL_KEY:
        return None
    if entry.get("format") != EMBEDDING_FORMAT:
        return None
    if entry.get("question") != faq["question"] or entry.get("answer") != faq["answer"]:
        return None
    vector = entry.get("vector")
    if not isinstance(vector, list) or len(vector) != dimension:
        return None
    if not all(isinstance(x, float) and math.isfinite(x) for x in vector):
        return None
    return vector


def select_best_faq(
    scores,
    faqs: list,
    *,
    min_similarity: float = MIN_SIMILARITY,
    min_margin: float = MIN_CONFIDENCE_MARGIN,
) -> tuple[dict | None, float]:
    """Deterministically rank by (-rounded_score, str(_id)) and enforce threshold + margin."""
    if not faqs:
        return None, 0.0
    ranked = sorted(
        (
            (round(float(score), 3), str(faq.get("_id", "")), faq)
            for score, faq in zip(scores, faqs, strict=True)
        ),
        key=lambda item: (-item[0], item[1]),
    )
    top_score, _, top_faq = ranked[0]
    if top_score < min_similarity:
        return None, top_score
    if len(ranked) > 1:
        margin = round(top_score - ranked[1][0], 3)
        if margin < min_margin:
            return None, top_score
    return top_faq, top_score


def match_best_faq(
    user_question: str,
    project_id: str,
    *,
    persist_embeddings: bool = True,
    min_similarity: float = MIN_SIMILARITY,
    min_margin: float = MIN_CONFIDENCE_MARGIN,
) -> tuple[dict | None, float]:
    faqs = load_faqs(project_id)
    if not faqs:
        return None, 0.0

    dimension = model.get_embedding_dimension()
    vectors = [cached_vector(faq, dimension) for faq in faqs]
    missing = [index for index, vector in enumerate(vectors) if vector is None]
    if missing:
        documents = [faqs[index] for index in missing]
        texts = [embedding_text(faq) for faq in documents]
        fresh = model.encode(texts, convert_to_tensor=True).tolist()
        for index, vector in zip(missing, fresh, strict=True):
            vectors[index] = vector
        if persist_embeddings:
            try:
                store_embeddings(
                    faq_collection,
                    project_id,
                    MODEL_KEY,
                    documents,
                    fresh,
                    embedding_format=EMBEDDING_FORMAT,
                )
            except PyMongoError:
                logging.getLogger(__name__).warning("Could not persist FAQ embeddings")

    query = model.encode(user_question, convert_to_tensor=True)
    candidates = torch.as_tensor(vectors, dtype=query.dtype, device=query.device)
    scores = util.cos_sim(query, candidates)[0]
    return select_best_faq(scores, faqs, min_similarity=min_similarity, min_margin=min_margin)


def get_best_faq(user_question: str, project_id: str) -> tuple[str, float]:
    faq, score = match_best_faq(user_question, project_id, persist_embeddings=True)
    if faq is None:
        return LOW_CONFIDENCE_MESSAGE, score
    return faq["answer"], score
