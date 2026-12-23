const params = new URLSearchParams(location.search);
const projectId = params.get("project_id")?.trim();
const previewOrigin = params.get("preview_origin");
const floating = params.get("floating") === "1";
const form = document.querySelector("form");
const input = document.querySelector("#question");
const button = form.querySelector("button");
const result = document.querySelector("#result");
const historyLog = document.querySelector("#history");
let busy = false;
let lastFailedQuestion;
let submitted = false;
let retryAt = null;
const noMatchAnswer = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";

// Mirrors the standalone visitor UI: accept delta-seconds or an HTTP-date.
function retryAfterDeadline(header, now = Date.now()) {
  const value = header?.trim();
  if (!value) return null;
  const deadline = /^\d+$/.test(value)
    ? now + Number(value) * 1000
    : /^[a-z]/i.test(value) ? Date.parse(value) : NaN;
  return Number.isSafeInteger(deadline) ? Math.max(now, deadline) : null;
}

function throttle(header) {
  retryAt = retryAfterDeadline(header);
  if (retryAt === null) {
    result.textContent = "Too many requests. Please wait a moment before trying again.";
    return;
  }
  function schedule() {
    const remaining = retryAt - Date.now();
    if (remaining <= 0) {
      retryAt = null;
      result.textContent = "Too many requests earlier. You can try again now.";
      updateButton();
      return;
    }
    result.textContent = "Too many requests. Wait at least " + Math.ceil(remaining / 1000) + " seconds before trying again.";
    // Unlock manual retry only. Never send a request from this timer.
    setTimeout(schedule, Math.min(remaining, 2147483647));
  }
  schedule();
}

function message(speaker, text) {
  const bubble = document.createElement("p");
  bubble.className = "bubble " + speaker;
  const label = document.createElement("span");
  label.className = "sr-only";
  label.textContent = speaker === "user" ? "You: " : "FAQ: ";
  bubble.append(label, document.createTextNode(text));
  historyLog.append(bubble);
  historyLog.scrollTop = historyLog.scrollHeight;
  return bubble;
}

function updateButton() {
  button.disabled = Boolean(previewOrigin) || busy || retryAt !== null || !projectId || !input.value.trim();
  for (const choice of document.querySelectorAll("#suggestions button")) {
    choice.disabled = Boolean(previewOrigin) || busy || retryAt !== null || !projectId;
  }
}

let greeting;
document.body.classList.toggle("floating", floating);
if (!projectId) {
  input.disabled = true;
  result.textContent = "This widget needs a website project ID.";
} else if (floating) {
  greeting = message("assistant", "Welcome! What would you like to know?");
} else {
  result.textContent = "Search by asking a question about this website.";
}

async function loadSettings() {
  const response = await fetch("../projects/" + encodeURIComponent(projectId) + "/widget-settings", {
    credentials: "omit", cache: "no-store",
  });
  if (!response.ok) return;
  renderSettings(await response.json());
}

function renderSettings(settings) {
  const theme = document.documentElement.style;
  theme.setProperty("--faq-accent", settings.accent);
  theme.setProperty("--faq-on-accent", settings.foreground);
  document.title = settings.title || "Website FAQ";
  document.querySelector("h1").textContent = settings.title || "Search the FAQs";
  if (greeting) greeting.lastChild.textContent = settings.welcome || "Welcome! What would you like to know?";
  else if (!submitted) result.textContent = settings.welcome || "Search by asking a question about this website.";
  const suggestions = document.querySelector("#suggestions");
  suggestions.replaceChildren();
  for (const question of settings.suggestions) {
    const choice = document.createElement("button");
    choice.disabled = Boolean(previewOrigin);
    choice.type = "button";
    choice.textContent = question;
    choice.addEventListener("click", () => {
      if (busy || retryAt !== null) return;
      input.value = question;
      updateButton();
      input.focus();
      form.requestSubmit();
    });
    suggestions.append(choice);
  }
  updateButton();
}

if (previewOrigin) {
  input.disabled = true;
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.origin !== previewOrigin || parent === window) return;
    const data = event.data;
    if (data?.type !== "intellifaq:preview" || data.projectId !== projectId) return;
    const settings = data.settings;
    if (!settings || !/^#[0-9a-f]{6}$/i.test(settings.accent) ||
        typeof settings.title !== "string" || typeof settings.welcome !== "string" ||
        !Array.isArray(settings.suggestions) || !settings.suggestions.every(item => typeof item === "string")) return;
    // Match the public API's higher-contrast foreground for a draft accent.
    const channels = [1, 3, 5].map(i => parseInt(settings.accent.slice(i, i + 2), 16) / 255);
    const [r, g, b] = channels.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    renderSettings({ ...settings, foreground: (luminance + 0.05) ** 2 > 0.0525 ? "#000000" : "#ffffff" });
  });
} else if (projectId) loadSettings().catch(() => { /* Use built-in defaults if settings are unavailable. */ });
input.addEventListener("input", updateButton);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = input.value.trim();
  if (previewOrigin || busy || retryAt !== null || !projectId || !question) return;

  submitted = true;
  busy = true;
  input.readOnly = true;
  updateButton();
  if (floating && question !== lastFailedQuestion) message("user", question);
  result.textContent = "Searching…";
  try {
    let response;
    try {
      response = await fetch("../ask", {
        method: "POST", credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId, question }),
      });
    } catch {
      lastFailedQuestion = question;
      result.textContent = "Could not reach the FAQ service. Check your connection. Try sending your question again.";
      return;
    }

    if (!response.ok) {
      lastFailedQuestion = question;
      if (response.status === 429) {
        throttle(response.headers.get("Retry-After"));
      } else if ([400, 413, 422].includes(response.status)) {
        result.textContent = "The FAQ service could not accept this question. Check or shorten it and try again.";
      } else {
        result.textContent = "The FAQ service returned an unexpected error. Please try again later.";
      }
      return;
    }

    let data;
    try { data = await response.json(); } catch { /* Invalid response body. */ }
    // The widget only consumes the answer; retain answer-only compatibility.
    if (typeof data?.answer !== "string" || !data.answer.trim()) {
      lastFailedQuestion = question;
      result.textContent = "The FAQ service returned an unreadable response. Please try again later.";
      return;
    }
    const answer = data.answer;
    if (floating) {
      message("assistant", answer);
      if (answer !== noMatchAnswer) input.value = "";
      result.textContent = "";
    } else {
      result.textContent = answer;
    }
    lastFailedQuestion = undefined;
  } finally {
    busy = false;
    input.readOnly = false;
    updateButton();
  }
});

if (floating && window.parent !== window) {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") window.parent.postMessage("intellifaq:minimize", "*");
  });
}
