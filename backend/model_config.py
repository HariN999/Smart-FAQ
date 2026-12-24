"""Model identity and retrieval defaults shared by retrieval and the application image."""
MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
MODEL_REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
EMBEDDING_FORMAT = "qa_v1"
MIN_SIMILARITY = 0.425
MIN_CONFIDENCE_MARGIN = 0.06
LOW_CONFIDENCE_MESSAGE = "Sorry, I couldn't find a confident answer. Try rephrasing your question."
