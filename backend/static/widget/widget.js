const projectId = new URLSearchParams(location.search).get("project_id");
const form = document.querySelector("form");
const input = document.querySelector("#question");
const button = form.querySelector("button");
const result = document.querySelector("#result");

if (!projectId?.trim()) {
  input.disabled = button.disabled = true;
  result.textContent = "This widget needs a website project ID.";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = input.value.trim();
  if (!question || button.disabled) return;

  button.disabled = true;
  input.readOnly = true;
  result.textContent = "Searching…";
  try {
    const response = await fetch("../ask", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: projectId, question }),
    });
    if (!response.ok) throw new Error("Request failed");
    const { answer } = await response.json();
    if (typeof answer !== "string") throw new Error("Missing answer");
    result.textContent = answer;
    button.textContent = "Ask";
  } catch {
    result.textContent = "Could not reach the FAQ service. Try again.";
    button.textContent = "Retry";
  } finally {
    input.readOnly = false;
    button.disabled = false;
  }
});
