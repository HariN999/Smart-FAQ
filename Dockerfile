FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS frontend
WORKDIR /build
COPY frontend/intellifaq-frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/intellifaq-frontend/ ./
RUN VITE_INTELLIFAQ_URL=same-origin npm run build

FROM python:3.11-slim-bookworm@sha256:ef56ae98435cc40d8a27020b0b32a9941515acd5840f0fba34858bb34dd362d1
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HF_HOME=/opt/model-cache
COPY backend/requirements-linux-amd64.lock ./
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes \
    --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-linux-amd64.lock
COPY backend/model_config.py ./
RUN python -c 'from model_config import MODEL_NAME, MODEL_REVISION; from sentence_transformers import SentenceTransformer; SentenceTransformer(MODEL_NAME, revision=MODEL_REVISION)' && chmod -R a+rX /opt/model-cache
ENV HF_HUB_OFFLINE=1
ARG INTELLIFAQ_VERSION=""
ARG INTELLIFAQ_COMMIT=""
ARG INTELLIFAQ_BUILD_TYPE=""
COPY LICENSE VERSION ./
COPY backend/*.py ./
RUN INTELLIFAQ_VERSION="$INTELLIFAQ_VERSION" INTELLIFAQ_COMMIT="$INTELLIFAQ_COMMIT" INTELLIFAQ_BUILD_TYPE="$INTELLIFAQ_BUILD_TYPE" python -c 'import json, os, pathlib, version; raw = os.environ["INTELLIFAQ_VERSION"].strip() or pathlib.Path("VERSION").read_text(encoding="utf-8").strip(); pathlib.Path("build_info.json").write_text(json.dumps({"version": raw.removeprefix("v"), "commit": os.environ["INTELLIFAQ_COMMIT"].strip()[:40], "build_type": os.environ["INTELLIFAQ_BUILD_TYPE"].strip()}) + "\n", encoding="utf-8"); info = version.get_build_info(); print("Built IntelliFAQ", info["display_version"], info["build_type"])'
COPY backend/static ./static
COPY --from=frontend /build/dist ./frontend-dist
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
