import { useEffect, useRef, useState } from "react";
import { askQuestion } from "../api/faqApi";
import AnswerCard from "./AnswerCard";

function errorMessage(error, retryAt) {
  switch (error.kind) {
    case "throttled":
      if (retryAt !== null) {
        const seconds = Math.ceil((retryAt - Date.now()) / 1000);
        return `Too many requests. Wait at least ${Math.max(1, seconds)} seconds before trying again.`;
      }
      return error.retryAt === null
        ? "Too many requests. Please wait a moment before trying again."
        : "Too many requests earlier. You can try again now.";
    case "network":
      return "Could not reach the FAQ service. Check your connection and try again.";
    case "http":
      if (error.status === 400 || error.status === 413 || error.status === 422) {
        return "The FAQ service could not accept this question. Check or shorten it and try again.";
      }
      return "The FAQ service returned an unexpected error. Please try again later.";
    default:
      return "The FAQ service returned an unreadable response. Please try again later.";
  }
}

export default function ChatBox({ projectId = "" } = {}) {
  const [question, setQuestion] = useState("");
  const [response, setResponse] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [retryAt, setRetryAt] = useState(null);
  const pending = useRef(false);
  const retryDeadline = useRef(null);

  useEffect(() => {
    if (retryAt === null) return;
    let timer;
    function schedule() {
      const remaining = retryAt - Date.now();
      if (remaining <= 0) {
        retryDeadline.current = null;
        setRetryAt(null);
      } else {
        timer = setTimeout(schedule, Math.min(remaining, 2147483647));
      }
    }
    schedule();
    return () => clearTimeout(timer);
  }, [retryAt]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!question.trim() || pending.current || retryDeadline.current > Date.now()) return;

    pending.current = true;
    setLoading(true);
    setResponse(null);
    setError(null);
    try {
      setResponse(await askQuestion(question, projectId || undefined));
    } catch (failure) {
      setError(failure);
      if (failure.kind === "throttled" && failure.retryAt > Date.now()) {
        retryDeadline.current = failure.retryAt;
        setRetryAt(failure.retryAt);
      }
    } finally {
      pending.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="ai-surface">
      <form className="visitor-form" onSubmit={handleSubmit}>
        <label htmlFor="visitor-question">Your question</label>
        <div className="input-row">
          <input
            id="visitor-question"
            className="input"
            type="text"
            placeholder="What would you like to know?"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            readOnly={loading}
          />
          <button
            className="button"
            type="submit"
            disabled={loading || retryAt !== null || !question.trim()}
          >
            {loading ? "Searching…" : "Search FAQs"}
          </button>
        </div>
      </form>

      <div role="status" aria-atomic="true">
        {loading && (
          <div className="loading-container">
            <div className="loading-spinner" aria-hidden="true"></div>
            <p>Searching published FAQs…</p>
          </div>
        )}
        {response && !loading && <AnswerCard data={response} />}
      </div>
      <div role="alert">
        {error && <p className={error.kind === "throttled" ? "visitor-feedback warning" : "visitor-feedback"}>
          {errorMessage(error, retryAt)}
        </p>}
      </div>
    </div>
  );
}
