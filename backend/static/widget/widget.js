const params = new URLSearchParams(location.search);
const projectId = params.get("project_id")?.trim();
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
  const settings = await response.json();
  const theme = document.documentElement.style;
  theme.setProperty("--faq-accent", settings.accent);
  theme.setProperty("--faq-on-accent", settings.foreground);
  if (settings.title) {
    document.title = settings.title;
    document.querySelector("h1").textContent = settings.title;
  }
  if (settings.welcome) {
    if (greeting) greeting.lastChild.textContent = settings.welcome;
    else if (!submitted) result.textContent = settings.welcome;
  }
  const suggestions = document.querySelector("#suggestions");
  for (const question of settings.suggestions) {
    const choice = document.createElement("button");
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

if (projectId) loadSettings().catch(() => { /* Use built-in defaults if settings are unavailable. */ });
input.addEventListener("input", updateButton);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = input.value.trim();
  if (busy || !projectId || !question) return;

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
