import { serviceUrl } from "./serviceUrl.js";

export async function askQuestion(question) {
  const response = await fetch(`${serviceUrl}/ask`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question }),
  });

  return response.json();
}