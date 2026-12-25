"""
IntelliFAQ API - Main Application File
This FastAPI application provides endpoints for FAQ question answering and admin management.
"""

import logging
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Literal

import inbox
import repository
import updates
from version import get_build_info

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from browser_security import BrowserSecurityMiddleware
from settings import config as app_config, public_widget_origin
from private_errors import PrivateErrorsMiddleware
from pydantic import BaseModel, ConfigDict, Field, computed_field, SecretStr, field_validator
from chatbot import get_best_faq, match_best_faq
from model_config import LOW_CONFIDENCE_MESSAGE, MIN_SIMILARITY
from public_limits import AskBodyLimit, MAX_QUESTION_CHARS, MAX_PROJECT_CHARS, search_budget
from auth import ADMIN_USERNAME, create_token, decode_token, valid_credentials, login_throttle
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer
from fastapi.exceptions import RequestValidationError
from jwt.exceptions import PyJWTError as JWTError
from database import faq_collection, project_collection, unanswered_questions, system_settings_collection
from pymongo import timeout as mongo_timeout
from pymongo.errors import ConnectionFailure, PyMongoError
from migrate_default_project import DEFAULT_PROJECT_ID, ensure_indexes
from bson import ObjectId


logger = logging.getLogger(__name__)

# Initialize HTTP Bearer security scheme for JWT token authentication
security = HTTPBearer(auto_error=False)

def verify_token(credentials=Depends(security)):
    if credentials is not None:
        try:
            return decode_token(credentials.credentials)
        except (JWTError, ValueError, TypeError):
            pass
    raise HTTPException(status_code=401, detail="Invalid or expired session",
                        headers={"WWW-Authenticate": "Bearer"})


# Initialize FastAPI application with title
@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure required query indexes exist idempotently before serving traffic."""
    expected_id = app_config("INTELLIFAQ_INSTALL_ID", default="").strip()
    actual_id = app_config("INTELLIFAQ_PROJECT_NAME", default="").strip()
    if expected_id and actual_id != expected_id:
        raise RuntimeError(
            f"Installation identity mismatch: expected COMPOSE_PROJECT_NAME={expected_id} "
            f"in .env (got '{actual_id}'). Restore .env or run: docker compose run --rm setup"
        )
    last_error = None
    for attempt in range(5):
        try:
            with mongo_timeout(5):
                ensure_indexes(project_collection.database)
            last_error = None
            break
        except PyMongoError as exc:
            last_error = exc
            if attempt < 4:
                time.sleep(1)
    if last_error is not None:
        logger.error("Failed to initialize database indexes (%s)", type(last_error).__name__)
        raise RuntimeError(
            "Database unavailable or credentials invalid during startup index initialization. "
            "Check MongoDB status and configuration."
        ) from None
    yield


app = FastAPI(title="IntelliFAQ API", version=get_build_info()["version"], lifespan=lifespan)
class WidgetFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        # Public embed URLs stay stable. Revalidate cached assets across upgrades.
        response.headers["Cache-Control"] = "no-cache"
        return response


app.mount("/widget", WidgetFiles(directory=Path(__file__).parent / "static" / "widget", html=True), name="widget")

app.add_middleware(AskBodyLimit)
app.add_middleware(PrivateErrorsMiddleware)
app.add_middleware(BrowserSecurityMiddleware)


@app.exception_handler(PyMongoError)
async def database_error(request: Request, exc: PyMongoError):
    # Driver messages can contain connection details or document values.
    operation = getattr(request.scope.get("endpoint"), "__name__", "unknown")
    logger.error("Database error in %s (%s)", operation, type(exc).__name__)
    if isinstance(exc, ConnectionFailure) or exc.timeout:
        return JSONResponse(status_code=503, content={"detail": "Database temporarily unavailable."})
    return JSONResponse(status_code=500, content={"detail": "Database operation failed."})


# Compatibility alias for minimum similarity (Issue #5). chatbot.match_best_faq() enforces
# both MIN_SIMILARITY (0.425) and MIN_CONFIDENCE_MARGIN (0.06) as the single decision path.
LOW_CONFIDENCE_THRESHOLD = MIN_SIMILARITY


# -----------------------------
# Request / Response Schemas
# -----------------------------

class QuestionRequest(BaseModel):
    """Schema for incoming user questions."""
    question: str = Field(max_length=MAX_QUESTION_CHARS)
    project_id: str = Field(default=DEFAULT_PROJECT_ID, max_length=MAX_PROJECT_CHARS, pattern=r"\S")

    @field_validator("question")
    @classmethod
    def require_question(cls, value: str) -> str:
        if not inbox.normalized(value):
            raise ValueError("Question must contain more than whitespace or question marks")
        return value


class AnswerResponse(BaseModel):
    """Schema for FAQ answer responses."""
    answer: str  # The answer text to return to user
    confidence: float | None = None  # Confidence score (0-1), prepares Issue #7


# -----------------------------
# API ROUTES (Issue #9)
# -----------------------------

FRONTEND_DIST = Path(__file__).with_name("frontend-dist")


@app.get("/healthz", include_in_schema=False)
def health():
    try:
        with mongo_timeout(2):
            project_collection.database.command("ping")
    except PyMongoError:
        raise HTTPException(status_code=503, detail="Database temporarily unavailable.") from None
    return {"status": "ok"}


@app.get("/")
@app.get("/index.html", include_in_schema=False)
def root():
    """Redirect packaged installations to the administrator login experience."""
    if FRONTEND_DIST.is_dir():
        return RedirectResponse(url="/admin/", status_code=302)
    return {"message": "IntelliFAQ FastAPI running"}


@app.post("/ask", response_model=AnswerResponse)
def ask_question(data: QuestionRequest):
    """
    Main endpoint for users to ask questions and receive FAQ answers.
    Uses semantic similarity to find the best matching FAQ.
    
    Args:
        data: QuestionRequest containing the user's question
        
    Returns:
        AnswerResponse: Contains the answer text and confidence score
        
    Logic:
        1. Find best matching FAQ using sentence embeddings
        2. Check if confidence meets threshold (Issue #5)
        3. Return answer or low confidence message
    """
    # Get the best matching FAQ from the chatbot module
    with search_budget.enter():
        result = get_best_faq(data.question, data.project_id)

    # Handle different return formats (with or without confidence score)
    if isinstance(result, tuple):
        # If tuple returned, unpack answer and confidence
        answer, confidence = result
    else:
        # If only answer returned (legacy format), set confidence to None
        answer = result
        confidence = None

    # Issue #5: If confidence is below threshold, return generic message
    if answer == LOW_CONFIDENCE_MESSAGE or (confidence is not None and confidence < LOW_CONFIDENCE_THRESHOLD):
        answer = LOW_CONFIDENCE_MESSAGE
        try:
            if repository.project_exists(project_collection, data.project_id):
                inbox.record(unanswered_questions, data.project_id, data.question, datetime.now(timezone.utc))
        except PyMongoError:
            logger.warning("Could not record unanswered FAQ question")

    return {
        "answer": answer,
        "confidence": confidence
    }


# -----------------------------
# Admin Authentication Routes
# -----------------------------

class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=256)
    password: SecretStr = Field(min_length=1, max_length=1024)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    if request.url.path == "/admin/login":
        return JSONResponse(status_code=422, content={"detail": "Invalid login request"})
    return JSONResponse(status_code=422, content={"detail": "Invalid request"})


@app.post("/admin/login")
def login(data: LoginRequest):
    accepted, retry_after = login_throttle.attempt(
        lambda: valid_credentials(data.username, data.password.get_secret_value())
    )
    if accepted is None:
        raise HTTPException(status_code=429, detail="Too many login attempts. Try again later.",
                            headers={"Retry-After": str(retry_after)})
    if not accepted:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    token = create_token(ADMIN_USERNAME)
    return {"access_token": token, "expires_at": decode_token(token)["exp"]}


@app.get("/admin/protected")
def protected_route(user=Depends(verify_token)):
    """
    Test endpoint to verify admin authentication is working.
    Requires valid JWT token in Authorization header.
    
    Args:
        user: Injected by verify_token dependency (unused but validates token)
        
    Returns:
        dict: Confirmation message if token is valid
    """
    return {"message": "Admin access granted"}


# -----------------------------
# Admin FAQ Management Routes
# -----------------------------

MAX_PROJECT_NAME_CHARS = 100
MAX_FAQ_ANSWER_CHARS = 4000


class ProjectCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, str_min_length=1)
    name: str = Field(max_length=MAX_PROJECT_NAME_CHARS)


# Deployment metadata is returned to the dashboard without storing it in MongoDB.
PUBLIC_WIDGET_ORIGIN = public_widget_origin()


def dashboard_project(project):
    if PUBLIC_WIDGET_ORIGIN:
        return {**project, "public_widget_origin": PUBLIC_WIDGET_ORIGIN}
    return project


@app.get("/admin/projects")
def list_projects(user=Depends(verify_token)):
    return [dashboard_project(p) for p in repository.list_projects(project_collection)]


@app.post("/admin/projects", status_code=201)
def create_project(data: ProjectCreateRequest, user=Depends(verify_token)):
    return dashboard_project(repository.create_project(project_collection, data.name))


@app.delete("/admin/projects/{project_id}")
def delete_project(project_id: str, user=Depends(verify_token)):
    """Permanently delete a project and all of its associated FAQs, embeddings, inbox records, and settings."""
    result = repository.delete_project(project_collection, faq_collection, unanswered_questions, project_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"message": "Project deleted", **result}


def selected_project(project_id: str = DEFAULT_PROJECT_ID, user=Depends(verify_token)):
    if not repository.project_exists(project_collection, project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    return project_id


class WidgetSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(default="", max_length=80)
    accent: str = Field(default="#1a4d52", pattern=r"^#[0-9A-Fa-f]{6}$")
    welcome: str = Field(default="", max_length=300)
    suggestions: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(default_factory=list, max_length=5)


class PublicWidgetSettings(WidgetSettings):
    @computed_field
    @property
    def foreground(self) -> str:
        # Choose the higher WCAG contrast ratio against the configured accent.
        channels = [int(self.accent[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
        luminance = sum(c * w for c, w in zip(linear, (0.2126, 0.7152, 0.0722)))
        return "#000000" if (luminance + 0.05) ** 2 > 0.0525 else "#ffffff"


@app.get("/projects/{project_id}/widget-settings", response_model=PublicWidgetSettings)
def get_widget_settings(project_id: str, response: Response):
    settings = repository.widget_settings(project_collection, project_id)
    if settings is None:
        raise HTTPException(status_code=404, detail="Project not found")
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return settings


@app.put("/admin/projects/{project_id}/widget-settings", response_model=WidgetSettings)
def put_widget_settings(project_id: str, settings: WidgetSettings, user=Depends(verify_token)):
    if not repository.save_widget_settings(project_collection, project_id, settings.model_dump()):
        raise HTTPException(status_code=404, detail="Project not found")
    return settings


class TestSearchRequest(BaseModel):
    question: str = Field(max_length=MAX_QUESTION_CHARS)

    @field_validator("question")
    @classmethod
    def require_question(cls, value: str) -> str:
        if not inbox.normalized(value):
            raise ValueError("Question must contain more than whitespace or question marks")
        return value


class TestSearchResponse(BaseModel):
    answer: str
    confidence: float
    matched: bool
    matched_question: str | None = None


@app.post("/admin/projects/{project_id}/test-search", response_model=TestSearchResponse)
def test_project_search(project_id: str, data: TestSearchRequest, user=Depends(verify_token)):
    """Test published FAQ retrieval without modifying FAQs, embeddings, settings, or the inbox."""
    if not repository.project_exists(project_collection, project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    with search_budget.enter():
        faq, confidence = match_best_faq(data.question, project_id, persist_embeddings=False)
    if faq is None or confidence < LOW_CONFIDENCE_THRESHOLD:
        return {
            "answer": LOW_CONFIDENCE_MESSAGE,
            "confidence": confidence,
            "matched": False,
            "matched_question": None,
        }
    return {
        "answer": faq["answer"],
        "confidence": confidence,
        "matched": True,
        "matched_question": faq["question"],
    }


@app.get("/admin/unanswered-questions")
def get_unanswered_questions(project_id=Depends(selected_project)):
    return inbox.open_groups(unanswered_questions, project_id)


class DraftReview(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, str_min_length=1)
    action: Literal["draft"]
    question: str = Field(max_length=MAX_QUESTION_CHARS)
    answer: str = Field(max_length=MAX_FAQ_ANSWER_CHARS)


class LinkReview(BaseModel):
    action: Literal["link"]
    faq_id: str


class DismissReview(BaseModel):
    action: Literal["dismiss"]


@app.post("/admin/unanswered-questions/{group_id}/review")
def review_question(group_id: str, data: Annotated[DraftReview | LinkReview | DismissReview,
                                                    Field(discriminator="action")],
                    project_id=Depends(selected_project)):
    try:
        return inbox.review(unanswered_questions, faq_collection, project_id, group_id, data.model_dump())
    except PyMongoError as exc:
        logger.error("Could not complete inbox review (%s)", type(exc).__name__)
        raise HTTPException(503, "Could not complete review. Retry this action.") from exc


@app.get("/admin/faqs")
def get_faqs(project_id=Depends(selected_project)):
    faqs = repository.list_faqs(faq_collection, project_id)
    for faq in faqs:
        faq["_id"] = str(faq["_id"])
        faq.setdefault("published", True)
    return faqs


class FAQUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, str_min_length=1)

    question: str = Field(max_length=MAX_QUESTION_CHARS)
    answer: str = Field(max_length=MAX_FAQ_ANSWER_CHARS)


@app.post("/admin/faqs")
def add_faq(data: FAQUpdateRequest, project_id=Depends(selected_project)):
    repository.add_faq(faq_collection, project_id, data.question, data.answer)
    return {"message": "FAQ added"}


def parse_faq_id(faq_id):
    if not ObjectId.is_valid(faq_id):
        raise HTTPException(status_code=400, detail="Invalid FAQ ID")
    return ObjectId(faq_id)


@app.put("/admin/faqs/{faq_id}")
def update_faq(faq_id: str, data: FAQUpdateRequest, project_id=Depends(selected_project)):
    if not repository.update_faq(faq_collection, project_id, parse_faq_id(faq_id), data.model_dump()):
        raise HTTPException(status_code=404, detail="FAQ not found")
    return {"message": "FAQ updated"}


class FAQPublicationRequest(BaseModel):
    published: bool


@app.patch("/admin/faqs/{faq_id}/publication")
def set_faq_publication(
    faq_id: str,
    data: FAQPublicationRequest,
    project_id=Depends(selected_project),
):
    if not repository.update_faq(faq_collection, project_id, parse_faq_id(faq_id), data.model_dump()):
        raise HTTPException(status_code=404, detail="FAQ not found")
    return {"message": "FAQ publication updated", "published": data.published}


@app.delete("/admin/faqs/{faq_id}")
def delete_faq(faq_id: str, project_id=Depends(selected_project)):
    if not repository.delete_faq(faq_collection, project_id, parse_faq_id(faq_id)):
        raise HTTPException(status_code=404, detail="FAQ not found")
    return {"message": "FAQ deleted"}


# -----------------------------
# Admin Software Updates Routes
# -----------------------------

class UpdatePreferencesRequest(BaseModel):
    auto_check_enabled: bool


class UpdateDismissRequest(BaseModel):
    version: str = Field(min_length=1, max_length=64)


@app.get("/admin/system/updates")
def get_system_updates(user=Depends(verify_token)):
    return updates.get_update_status(system_settings_collection)


@app.post("/admin/system/updates/check")
def trigger_system_update_check(user=Depends(verify_token)):
    return updates.check_for_updates(system_settings_collection)


@app.put("/admin/system/updates/preferences")
def update_system_update_preferences(data: UpdatePreferencesRequest, user=Depends(verify_token)):
    return updates.set_auto_check_enabled(system_settings_collection, data.auto_check_enabled)


@app.post("/admin/system/updates/dismiss")
def dismiss_system_update(data: UpdateDismissRequest, user=Depends(verify_token)):
    try:
        return updates.dismiss_update_version(system_settings_collection, data.version)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


# Match API and widget routes before looking up packaged frontend files.
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
