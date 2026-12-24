import { useEffect, useId, useState } from "react";
import { useProjectEdits } from "../hooks/useProjectEdits";
import { useReviewFocus } from "../hooks/useReviewControls";
import { fetchFaqs, reviewQuestion } from "../api/adminApi";
import { FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, lengthError } from "../api/inputLimits";

export default function InboxItem({ item, token, projectId, onAuthError, onReviewed, registerDirty, operation }) {
  const pending = item.pending_draft;
  const [action, setAction] = useState(pending ? "draft" : "");
  const [question, setQuestion] = useState(pending?.question ?? item.question);
  const [answer, setAnswer] = useState(pending?.answer ?? "");
  const [options, setOptions] = useState([]);
  const [faqId, setFaqId] = useState("");
  const [error, setError] = useState("");
  const [uncertainDraft, setUncertainDraft] = useState(false);
  const errorId = useId();
  const { scope, move } = useReviewFocus();
  const key = "inbox:" + item.id;
  const loading = operation.current === key + ":load";
  const saving = operation.current === key + ":review";
  const busy = operation.current !== null;
  const dirty = Boolean(!pending && action);
  useProjectEdits(dirty);
  useEffect(() => {
    registerDirty(item.id, dirty);
    return () => registerDirty(item.id, false);
  }, [registerDirty, item.id, dirty]);

  function open(next, selector) {
    move(selector);
    setError("");
    setAction(next);
  }

  async function chooseLink() {
    if (!operation.begin(key + ":load")) return;
    setError("");
    try {
      const faqs = await fetchFaqs(token, projectId);
      setOptions(faqs);
      setFaqId("");
      open("link", "[data-link-select]");
    } catch (err) {
      if (!onAuthError(err)) {
        move("[role=alert]");
        setError("Could not load FAQs for this project. Choose Link existing FAQ again to retry.");
      }
    } finally {
      operation.end(key + ":load");
    }
  }

  const draftQuestionError = action === "draft" && question.trim() ? lengthError(question, FAQ_QUESTION_MAX, "FAQ question") : "";
  const draftAnswerError = action === "draft" && answer.trim() ? lengthError(answer, FAQ_ANSWER_MAX, "FAQ answer") : "";
  const saveDisabled = !action || (action === "draft" && (!question.trim() || !answer.trim() || Boolean(draftQuestionError || draftAnswerError))) ||
    (action === "link" && !faqId);

  async function submit(event) {
    event.preventDefault();
    if (saveDisabled || !operation.begin(key + ":review")) return;
    const decision = { action };
    if (action === "draft") Object.assign(decision, { question, answer });
    if (action === "link") decision.faq_id = faqId;
    setError("");
    try {
      await reviewQuestion(token, projectId, item.id, decision);
      onReviewed(action, scope.current);
    } catch (err) {
      if (!onAuthError(err)) {
        // The server may have reserved the exact draft decision before failing.
        // Retrying that same decision is safe; changing it could conflict.
        if (action === "draft") setUncertainDraft(true);
        move("[role=alert]");
        setError(action === "draft"
          ? "Draft save could not be confirmed. Retry the same draft, or refresh the inbox to check for a pending draft."
          : "Review could not be confirmed. Retry, or refresh the inbox to check its status.");
      }
    } finally {
      operation.end(key + ":review");
    }
  }

  const context = label => label + ": " + item.question;
  const labels = { draft: pending || uncertainDraft ? "Resume draft save" : "Save draft", link: "Link FAQ", dismiss: "Confirm dismissal" };
  const selected = options.find(faq => faq._id === faqId);

  return <li className="faq-item inbox-item review-card" ref={scope}>
    <div className="review-card-heading">
      <h4 className="faq-question">{item.question}</h4>
      {pending && <span className="publication-badge is-draft">Pending draft</span>}
    </div>
    <div className="inbox-meta">
      <span className="inbox-count">Asked {item.count} {item.count === 1 ? "time" : "times"}</span>
      <time dateTime={item.received_at}>Last asked {new Date(item.received_at).toLocaleString()}</time>
    </div>
    {action ? <form className="faq-editor review-editor" onSubmit={submit} aria-label={context({ draft: "Draft review", link: "Link review", dismiss: "Dismiss review" }[action])}>
      {action === "draft" && <>
        <h5>{pending || uncertainDraft ? "Resume draft save" : "Create a draft FAQ"}</h5>
        <p className="review-helper">{pending || uncertainDraft
          ? "Retry with the reserved question and answer. These fields are read-only to preserve recovery details."
          : "Save this question and your answer as a private draft and resolve this group. Publish the FAQ separately when ready."}</p>
        <label>FAQ question<input data-draft-question className="input" required readOnly={Boolean(pending || uncertainDraft || saving)} value={question}
          aria-invalid={draftQuestionError ? "true" : undefined}
          aria-describedby={draftQuestionError ? errorId + "-question-limit" : undefined}
          onChange={event => setQuestion(event.target.value)} /></label>
        {draftQuestionError && <p id={errorId + "-question-limit"} role="alert">{draftQuestionError}</p>}
        <div className="review-field">
          <label htmlFor={errorId + "-answer"}>Answer</label>
          <textarea id={errorId + "-answer"} className="input" required readOnly={Boolean(pending || uncertainDraft || saving)} value={answer}
            aria-invalid={draftAnswerError ? "true" : undefined}
            aria-describedby={draftAnswerError ? errorId + "-answer-limit" : undefined}
            onChange={event => setAnswer(event.target.value)} />
        </div>
        {draftAnswerError && <p id={errorId + "-answer-limit"} role="alert">{draftAnswerError}</p>}
      </>}
      {action === "link" && <>
        <h5>Link an existing FAQ</h5>
        <p className="review-helper">Resolve this question group using an existing FAQ in this project. Linking does not change or publish the FAQ.</p>
        <label>Existing FAQ
          <select data-link-select className="input" value={faqId} disabled={saving} onChange={event => setFaqId(event.target.value)} required>
            <option value="">{options.length ? "Choose a FAQ" : "No FAQs in this project"}</option>
            {options.map(faq => <option key={faq._id} value={faq._id}>{faq.question}</option>)}
          </select>
        </label>
        {selected && <p className="review-helper">Selected FAQ status: {selected.published === false ? "Draft (not visible to visitors)" : "Published"}</p>}
        {!options.length && <p className="review-helper" role="status">No FAQs are available to link. Cancel and create a draft FAQ instead.</p>}
      </>}
      {action === "dismiss" && <>
        <h5 tabIndex={-1} data-dismiss-heading>Dismiss this group?</h5>
        <p className="review-helper">This removes only this group from the inbox. Future submissions will start a new count.</p>
      </>}
      {error && <p id={errorId} role="alert" tabIndex={-1}>{error}</p>}
      {saving && <p className="review-progress" role="status">{action === "draft" ? "Saving draft…" : action === "link" ? "Linking FAQ…" : "Dismissing group…"}</p>}
      <div className="faq-actions">
        <button type="submit" className={action === "dismiss" ? "button button-danger" : "button"}
          aria-label={context(labels[action])} aria-describedby={error ? errorId : undefined}
          disabled={busy || saveDisabled}>{saving ? "Saving…" : labels[action]}</button>
        {!pending && !uncertainDraft && <button type="button" className="button faq-secondary" disabled={busy} onClick={() => {
          move("[data-inbox-action=" + action + "]");
          setAction(""); setError(""); setUncertainDraft(false);
          setQuestion(item.question); setAnswer(""); setFaqId("");
        }}>Cancel</button>}
      </div>
    </form> : <>
      {error && <p id={errorId} role="alert" tabIndex={-1}>{error}</p>}
      {loading && <p className="review-progress" role="status">Loading FAQs…</p>}
      <div className="faq-actions">
        <button type="button" className="button" data-inbox-action="draft" aria-label={context("Create draft FAQ")}
          disabled={busy} onClick={() => open("draft", "[data-draft-question]")}>Create draft FAQ</button>
        <button type="button" className="button faq-secondary" data-inbox-action="link" aria-label={context("Link existing FAQ")}
          aria-describedby={error ? errorId : undefined} disabled={busy} onClick={chooseLink}>{loading ? "Loading FAQs…" : "Link existing FAQ"}</button>
        <button type="button" className="button button-danger" data-inbox-action="dismiss" aria-label={context("Dismiss")}
          disabled={busy} onClick={() => open("dismiss", "[data-dismiss-heading]")}>Dismiss</button>
      </div>
    </>}
  </li>;
}
