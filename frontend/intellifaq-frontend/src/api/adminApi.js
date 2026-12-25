import { serviceUrl as API } from "./serviceUrl.js";

export async function adminLogin(username, password) {
  const res = await fetch(`${API}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  if (res.status === 429) throw new Error("Login temporarily unavailable");
  if (!res.ok) throw new Error("Login failed");
  return res.json();
}

export class AdminAuthError extends Error {
  constructor(message = "Your session expired or is invalid. Please sign in again.") {
    super(message);
    this.name = "AdminAuthError";
  }
}

async function adminRequest(token, path, method = "GET", body) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${API}/admin/${path}`, {
    method, headers, body: JSON.stringify(body),
  });
  if (response.status === 401 || response.status === 403) {
    throw new AdminAuthError();
  }
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

export function fetchProjects(token) {
  return adminRequest(token, "projects");
}

export function createProject(token, name) {
  return adminRequest(token, "projects", "POST", { name });
}

export function deleteProject(token, projectId) {
  return adminRequest(token, `projects/${encodeURIComponent(projectId)}`, "DELETE");
}

export function fetchUnansweredQuestions(token, projectId) {
  return adminRequest(token, `unanswered-questions?project_id=${encodeURIComponent(projectId)}`);
}

function faqPath(projectId, suffix = "") {
  return `faqs${suffix}?project_id=${encodeURIComponent(projectId)}`;
}

export function fetchFaqs(token, projectId) {
  return adminRequest(token, faqPath(projectId));
}

export function addFaq(token, projectId, faq) {
  return adminRequest(token, faqPath(projectId), "POST", faq);
}

export function updateFaq(token, projectId, id, faq) {
  return adminRequest(token, faqPath(projectId, `/${id}`), "PUT", faq);
}

export function setFaqPublication(token, projectId, id, published) {
  return adminRequest(token, faqPath(projectId, `/${id}/publication`), "PATCH", { published });
}

export function deleteFaq(token, projectId, id) {
  return adminRequest(token, faqPath(projectId, `/${id}`), "DELETE");
}

export function reviewQuestion(token, projectId, id, decision) {
  const path = `unanswered-questions/${encodeURIComponent(id)}/review?project_id=${encodeURIComponent(projectId)}`;
  return adminRequest(token, path, "POST", decision);
}

export async function fetchWidgetSettings(projectId) {
  const response = await fetch(`${API}/projects/${encodeURIComponent(projectId)}/widget-settings`, { credentials: "omit", cache: "no-store" });
  if (!response.ok) throw new Error("Could not load settings");
  return response.json();
}

export function saveWidgetSettings(token, projectId, settings) {
  return adminRequest(token, `projects/${encodeURIComponent(projectId)}/widget-settings`, "PUT", settings);
}

export function testProjectSearch(token, projectId, question) {
  return adminRequest(token, `projects/${encodeURIComponent(projectId)}/test-search`, "POST", { question });
}

export function fetchSystemUpdates(token) {
  return adminRequest(token, "system/updates");
}

export function checkSystemUpdates(token) {
  return adminRequest(token, "system/updates/check", "POST");
}

export function setUpdatePreferences(token, autoCheckEnabled) {
  return adminRequest(token, "system/updates/preferences", "PUT", { auto_check_enabled: Boolean(autoCheckEnabled) });
}

export function dismissSystemUpdate(token, version) {
  return adminRequest(token, "system/updates/dismiss", "POST", { version });
}
