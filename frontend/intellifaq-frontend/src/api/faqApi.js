import { serviceUrl } from "./serviceUrl.js";

// The existing /ask contract has no match flag. Only the server's exact
// fallback text identifies a no-match; never infer it from a client threshold.
export const NO_MATCH_ANSWER = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";

export class FaqRequestError extends Error {
  constructor(kind, { status, retryAt } = {}) {
    super(kind);
    this.name = "FaqRequestError";
    this.kind = kind;
    this.status = status;
    this.retryAt = retryAt;
  }
}

// Retry-After can contain delta-seconds or an HTTP-date. Missing, inaccessible
// (cross-origin), or invalid headers leave retry timing to the visitor.
export function retryAfterDeadline(header, now = Date.now()) {
  const value = header?.trim();
  if (!value) return null;
  const deadline = /^\d+$/.test(value)
    ? now + Number(value) * 1000
    : /^[a-z]/i.test(value) ? Date.parse(value) : NaN;
  return Number.isSafeInteger(deadline) ? Math.max(now, deadline) : null;
}

export async function askQuestion(question, projectId) {
  const payload = projectId ? { project_id: projectId, question } : { question };
  let response;
  try {
    response = await fetch(`${serviceUrl}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new FaqRequestError("network");
  }

  if (response.status === 429) {
    throw new FaqRequestError("throttled", {
      status: 429,
      retryAt: retryAfterDeadline(response.headers.get("Retry-After")),
    });
  }
  if (!response.ok) throw new FaqRequestError("http", { status: response.status });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new FaqRequestError("malformed");
  }
  // Cosine similarity can be negative; null is supported by AnswerResponse.
  const validScore = data?.confidence === null ||
    (Number.isFinite(data?.confidence) && data.confidence >= -1 && data.confidence <= 1);
  if (typeof data?.answer !== "string" || !data.answer.trim() || !validScore) {
    throw new FaqRequestError("malformed");
  }
  return { answer: data.answer, confidence: data.confidence, noMatch: data.answer === NO_MATCH_ANSWER };
}
