import { useEffect, useRef, useState } from "react";
import { testProjectSearch } from "../api/adminApi";
import ProjectSwitcher from "./ProjectSwitcher";

function formatConfidence(score, matched) {
  if (!Number.isFinite(score)) return "Score unavailable";
  const percent = Math.max(0, Math.min(100, Math.round(score * 100)));
  if (matched) return `${percent}% similarity (score ${score.toFixed(3)})`;
  return `${percent}% similarity (score ${score.toFixed(3)}) — not a confident match`;
}

export default function TestFaqSearch({
  token,
  projectId,
  project,
  projects = [],
  onSelectProject,
  disabled = false,
  onAuthError,
}) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  // Clear previous input, results, and invalidate any in-flight test whenever project changes.
  useEffect(() => {
    requestId.current += 1;
    setQuestion("");
    setResult(null);
    setError("");
    setLoading(false);
  }, [projectId]);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;
    const current = ++requestId.current;
    setLoading(true);
    setResult(null);
    setError("");
    try {
      const data = await testProjectSearch(token, projectId, trimmed);
      if (requestId.current === current) setResult(data);
    } catch (failure) {
      if (requestId.current !== current) return;
      if (!onAuthError(failure)) {
        if (failure.message === "Request failed (429)") {
          setError("Too many search requests. Wait a moment and try again.");
        } else if (failure.message === "Request failed (422)") {
          setError("Enter a valid question containing words or numbers.");
        } else if (failure.message === "Request failed (404)") {
          setError("This project could not be found. Refresh your project list and try again.");
        } else {
          setError("Could not test your FAQs. Check your connection and try again.");
        }
      }
    } finally {
      if (requestId.current === current) setLoading(false);
    }
  }

  return (
    <section className="faq-tester" aria-label="Test Your FAQs">
      <div className="faq-tester-head">
        <p className="faq-tester-desc">
          Test how your project’s published FAQs respond to real visitor questions before integrating IntelliFAQ into your website.
        </p>
        {project && onSelectProject && (
          <div className="faq-tester-project">
            <ProjectSwitcher
              projects={projects}
              project={project}
              disabled={disabled || loading}
              onSelect={onSelectProject}
            />
          </div>
        )}
      </div>

      <form className="faq-tester-form" onSubmit={handleSubmit}>
        <label htmlFor="test-faq-question" className="sr-only">Test question</label>
        <input
          id="test-faq-question"
          className="input"
          type="text"
          placeholder="Try a question a visitor might ask…"
          value={question}
          required
          readOnly={loading}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <button className="button" type="submit" disabled={loading || !question.trim()}>
          {loading ? "Testing…" : "Test question"}
        </button>
      </form>

      <p className="faq-tester-note">
        Test queries are never added to Unanswered Questions and do not modify FAQs or embeddings.
      </p>

      <div className="faq-tester-feedback" role="status" aria-live="polite">
        {loading && <p className="review-progress">Testing published FAQs…</p>}
        {result && !loading && (
          <div className={`faq-tester-result ${result.matched ? "is-matched" : "is-fallback"}`}>
            <div className="faq-tester-meta">
              <span className={`publication-badge ${result.matched ? "is-published" : "is-fallback"}`}>
                {result.matched ? "Matched" : "Fallback — no confident match"}
              </span>
              <span className="faq-tester-score">{formatConfidence(result.confidence, result.matched)}</span>
            </div>
            {result.matched && result.matched_question && (
              <p className="faq-tester-matched"><strong>Matched FAQ:</strong> {result.matched_question}</p>
            )}
            <p className="faq-tester-answer">{result.answer}</p>
            {!result.matched && (
              <p className="review-helper">No published FAQ matched with enough confidence (similarity and separation from other matches are both checked). Only published FAQs are searched; nothing was recorded in Unanswered Questions.</p>
            )}
          </div>
        )}
      </div>
      {error && (
        <p className="faq-tester-error" role="alert">{error}</p>
      )}
    </section>
  );
}
