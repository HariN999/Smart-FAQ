import { useState } from "react";
import { useProjectEdits } from "../hooks/useProjectEdits";
import { fetchFaqs, reviewQuestion } from "../api/adminApi";

export default function InboxItem({ item, token, projectId, onAuthError, onReviewed }) {
  const pending = item.pending_draft;
  const [action, setAction] = useState(pending ? "draft" : "");
  const [question, setQuestion] = useState(pending?.question ?? item.question);
  const [answer, setAnswer] = useState(pending?.answer ?? "");
  const [options, setOptions] = useState([]);
  const [faqId, setFaqId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useProjectEdits(Boolean(busy || (!pending && action) || (pending && (question !== pending.question || answer !== pending.answer))));

  async function chooseLink() {
    setBusy(true);
    setError("");
    try {
      const faqs = await fetchFaqs(token, projectId);
      setOptions(faqs);
      setFaqId("");
      setAction("link");
    } catch (err) {
      if (!onAuthError(err)) setError("Could not load FAQs. Try linking again.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const decision = { action };
    if (action === "draft") Object.assign(decision, { question, answer });
    if (action === "link") decision.faq_id = faqId;
    setBusy(true);
    setError("");
    try {
      await reviewQuestion(token, projectId, item.id, decision);
      onReviewed(action);
    } catch (err) {
      if (!onAuthError(err)) setError("Review could not be confirmed. Retry, or refresh the inbox to check its status.");
    } finally {
      setBusy(false);
    }
  }

  const saveDisabled = (action === "draft" && (!question.trim() || !answer.trim())) ||
    (action === "link" && !faqId);
  return (
    <li className="faq-item inbox-item">
      <div className="faq-copy">
        <div className="faq-question">{item.question}</div>
        <div className="inbox-meta">
          <span className="inbox-count">Asked {item.count} {item.count === 1 ? "time" : "times"}</span>
          <time dateTime={item.received_at}>Last asked {new Date(item.received_at).toLocaleString()}</time>
        </div>
      </div>
      {action ? (
        <form className="faq-editor" onSubmit={submit}>
          <fieldset disabled={busy}>
            {action === "draft" && <>
              <label>FAQ question<input className="input" required readOnly={Boolean(pending)} value={question}
                onChange={(event) => setQuestion(event.target.value)} /></label>
              <label>Answer<textarea className="input" required readOnly={Boolean(pending)} value={answer}
                onChange={(event) => setAnswer(event.target.value)} /></label>
            </>}
            {action === "link" && <label>Existing FAQ
              <select className="input" value={faqId} onChange={(event) => setFaqId(event.target.value)} required>
                <option value="">{options.length ? "Choose a FAQ" : "No FAQs in this project"}</option>
                {options.map((faq) => <option key={faq._id} value={faq._id}>{faq.question}</option>)}
              </select>
            </label>}
            {action === "dismiss" && <p>Dismiss this group? Future submissions will start a new count.</p>}
            <div className="faq-actions">
              <button className="button" disabled={saveDisabled}>{busy ? "Saving…" :
                { draft: pending ? "Resume draft save" : "Save draft", link: "Link FAQ", dismiss: "Confirm dismissal" }[action]}</button>
              {!pending && <button type="button" className="button faq-secondary" onClick={() => {
                setAction(""); setError("");
              }}>Cancel</button>}
            </div>
          </fieldset>
        </form>
      ) : <div className="faq-actions">
        <button className="button faq-secondary" disabled={busy} onClick={() => setAction("draft")}>Create draft FAQ</button>
        <button className="button faq-secondary" disabled={busy} onClick={chooseLink}>Link existing FAQ</button>
        <button className="button button-danger" disabled={busy} onClick={() => setAction("dismiss")}>Dismiss</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}
