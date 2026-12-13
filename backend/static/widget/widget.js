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
  button.disabled = busy || !projectId || !input.value.trim();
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
      if (busy) return;
      input.value = question;
      updateButton();
      input.focus();
      form.requestSubmit();
    });
    suggestions.append(choice);
  }
}

if (previewOrigin) {
  input.disabled = true;
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.origin !== previewOrigin || parent === window) return;
    const data = event.data;
    if (data?.type !== "smartfaq:preview" || data.projectId !== projectId) return;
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
  if (previewOrigin || busy || !projectId || !question) return;

  submitted = true;
  busy = true;
  input.readOnly = true;
  updateButton();
  if (floating && question !== lastFailedQuestion) message("user", question);
  result.textContent = "Searching…";
  try {
    const response = await fetch("../ask", {
      method: "POST", credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projectId, question }),
    });
    if (!response.ok) throw new Error("Request failed");
    const { answer } = await response.json();
    if (typeof answer !== "string" || !answer.trim()) throw new Error("Missing answer");
    if (floating) {
      message("assistant", answer);
      input.value = "";
      result.textContent = "";
    } else {
      result.textContent = answer;
    }
    lastFailedQuestion = undefined;
  } catch {
    lastFailedQuestion = question;
    result.textContent = "Could not reach the FAQ service. Try sending your question again.";
  } finally {
    busy = false;
    input.readOnly = false;
    updateButton();
  }
});

if (floating && window.parent !== window) {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") window.parent.postMessage("smartfaq:minimize", "*");
  });
}
