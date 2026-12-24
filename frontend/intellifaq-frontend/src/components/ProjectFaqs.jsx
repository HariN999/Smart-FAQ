import { useState } from "react";
import { addFaq, updateFaq, setFaqPublication, deleteFaq } from "../api/adminApi";
import { FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, lengthError } from "../api/inputLimits";
import { useProjectEdits } from "../hooks/useProjectEdits";
import { useReviewFocus } from "../hooks/useReviewControls";

const published = faq => faq.published !== false;
const rowSelector = id => '[data-faq-id="' + CSS.escape(id) + '"]';

function StatusBadge({ faq }) {
  return <span className={"publication-badge " + (published(faq) ? "is-published" : "is-draft")}>
    {published(faq) ? "Published" : "Draft"}
  </span>;
}

export default function ProjectFaqs({ token, projectId, onAuthError, list, openFloatingScript, operation }) {
  const { items: faqs, setItems: setFaqs, status, reload } = list;
  const [search, setSearch] = useState("");
  const [publication, setPublication] = useState("all");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [draft, setDraft] = useState(null);
  const [createError, setCreateError] = useState("");
  const [rowErrors, setRowErrors] = useState({});
  const [feedback, setFeedback] = useState("");
  const { scope, move } = useReviewFocus();
  const busy = operation.current !== null;
  const adding = operation.current === "faq:add";
  const saving = id => operation.current === "faq:save:" + id;
  const pending = id => ["publish", "unpublish", "delete"].find(action => operation.current === "faq:" + action + ":" + id);
  useProjectEdits(Boolean(question || answer || draft));

  function clearRowError(id) {
    setRowErrors(errors => {
      const next = { ...errors };
      delete next[id];
      return next;
    });
  }

  function failRow(faq, action, message, origin) {
    move(rowSelector(faq._id) + " [role=alert]", origin);
    setRowErrors(errors => ({ ...errors, [faq._id]: { action, message } }));
  }

  const addQuestionError = question.trim() ? lengthError(question, FAQ_QUESTION_MAX, "FAQ question") : "";
  const addAnswerError = answer.trim() ? lengthError(answer, FAQ_ANSWER_MAX, "FAQ answer") : "";
  const editQuestionError = draft?.question?.trim() ? lengthError(draft.question, FAQ_QUESTION_MAX, "FAQ question") : "";
  const editAnswerError = draft?.answer?.trim() ? lengthError(draft.answer, FAQ_ANSWER_MAX, "FAQ answer") : "";

  async function handleAdd(event) {
    event.preventDefault();
    if (status !== "ready" || draft || !question.trim() || !answer.trim() || addQuestionError || addAnswerError || !operation.begin("faq:add")) return;
    const origin = event.currentTarget;
    setCreateError("");
    setFeedback("");
    try {
      await addFaq(token, projectId, { question: question.trim(), answer: answer.trim() });
      move("#new-faq-question", origin);
      setQuestion("");
      setAnswer("");
      setFeedback("Draft saved. Review and publish it when ready.");
      // The API returns no ID. Fetch the authoritative list, never synthesize a row.
      reload();
    } catch (error) {
      if (!onAuthError(error)) {
        move("#faq-create-error", origin);
        setCreateError("Could not confirm draft creation. Your entries are still here. Check existing FAQs before trying again to avoid a duplicate.");
      }
    } finally {
      operation.end("faq:add");
    }
  }

  async function handleSave(event, faq) {
    event.preventDefault();
    if (status !== "ready" || !draft?.question.trim() || !draft?.answer.trim() || editQuestionError || editAnswerError) return;
    const key = "faq:save:" + faq._id;
    if (!operation.begin(key)) return;
    const origin = event.currentTarget.closest(".faq-item");
    const changes = { question: draft.question.trim(), answer: draft.answer.trim() };
    clearRowError(faq._id);
    setFeedback("");
    try {
      await updateFaq(token, projectId, faq._id, changes);
      move(rowSelector(faq._id) + " [data-action=edit]", origin, "[data-faq-heading]");
      setFaqs(items => items.map(item => item._id === faq._id ? { ...item, ...changes } : item));
      setDraft(null);
      setFeedback("FAQ saved.");
    } catch (error) {
      if (!onAuthError(error)) failRow(faq, "save", "Could not save this FAQ. Your edits are still here. Try Save again.", origin);
    } finally {
      operation.end(key);
    }
  }

  async function handlePublication(faq, origin) {
    const makePublic = !published(faq);
    const action = makePublic ? "publish" : "unpublish";
    const key = "faq:" + action + ":" + faq._id;
    if (status !== "ready" || draft || !operation.begin(key)) return;
    clearRowError(faq._id);
    setFeedback("");
    try {
      await setFaqPublication(token, projectId, faq._id, makePublic);
      move(rowSelector(faq._id) + " [data-action=publication]", origin, "[data-faq-heading]");
      setFaqs(items => items.map(item => item._id === faq._id ? { ...item, published: makePublic } : item));
      setFeedback(makePublic ? "FAQ published. Visitors can now retrieve this answer." : "FAQ unpublished. Visitors can no longer retrieve this answer.");
    } catch (error) {
      if (!onAuthError(error)) failRow(faq, action, "Could not confirm " + (makePublic ? "publication" : "unpublication") + ". Try " + (makePublic ? "Publish" : "Unpublish") + " again, or check the FAQ list.", origin);
    } finally {
      operation.end(key);
    }
  }

  async function handleDelete(faq, origin) {
    if (status !== "ready" || draft || busy) return;
    if (!window.confirm("Are you sure you want to delete this FAQ? This removes its answer from the project.")) return;
    const key = "faq:delete:" + faq._id;
    if (!operation.begin(key)) return;
    clearRowError(faq._id);
    setFeedback("");
    try {
      await deleteFaq(token, projectId, faq._id);
      move("[data-faq-heading]", origin);
      setFaqs(items => items.filter(item => item._id !== faq._id));
      setFeedback("FAQ deleted.");
    } catch (error) {
      if (!onAuthError(error)) failRow(faq, "delete", "Could not confirm deletion. Check the FAQ list, or choose Delete again to retry.", origin);
    } finally {
      operation.end(key);
    }
  }

  const query = search.trim().toLowerCase();
  const matches = faqs.filter(faq => {
    const state = published(faq) ? "published" : "draft";
    return (publication === "all" || publication === state) &&
      (faq.question.toLowerCase().includes(query) || faq.answer.toLowerCase().includes(query));
  });

  return (
    <div ref={scope} className="review-workspace">
      <form className="faq-create review-form" onSubmit={handleAdd} aria-labelledby="faq-create-heading">
        <div>
          <h3 id="faq-create-heading">Create a draft FAQ</h3>
          <p>Write a question and answer. New FAQs are saved as drafts and stay private until you publish them.</p>
        </div>
        <label htmlFor="new-faq-question">New FAQ question</label>
        <input id="new-faq-question" className="input" placeholder="Question" value={question} required readOnly={adding}
          aria-invalid={addQuestionError ? "true" : undefined}
          onChange={event => setQuestion(event.target.value)}
          aria-describedby={[addQuestionError ? "new-faq-question-limit" : "", createError ? "faq-create-error" : ""].filter(Boolean).join(" ") || undefined} />
        {addQuestionError && <p id="new-faq-question-limit" role="alert">{addQuestionError}</p>}
        <label htmlFor="new-faq-answer">New FAQ answer</label>
        <textarea id="new-faq-answer" className="input" placeholder="Answer" value={answer} required readOnly={adding}
          aria-invalid={addAnswerError ? "true" : undefined}
          onChange={event => setAnswer(event.target.value)}
          aria-describedby={[addAnswerError ? "new-faq-answer-limit" : "", createError ? "faq-create-error" : ""].filter(Boolean).join(" ") || undefined} />
        {addAnswerError && <p id="new-faq-answer-limit" role="alert">{addAnswerError}</p>}
        {createError && <p id="faq-create-error" role="alert" tabIndex={-1}>{createError}</p>}
        {adding && <p className="review-progress" role="status">Saving draft…</p>}
        {draft && <p className="review-helper">Save or cancel the open FAQ edit before creating another draft.</p>}
        <div className="faq-actions">
          <button className="button" type="submit" disabled={busy || status !== "ready" || Boolean(draft) || !question.trim() || !answer.trim() || Boolean(addQuestionError || addAnswerError)}>
            {adding ? "Saving draft…" : "Add FAQ as draft"}
          </button>
          {createError && <button type="button" className="button faq-secondary" disabled={busy || status === "loading" || Boolean(draft)}
            onClick={() => reload()}>Check existing FAQs</button>}
        </div>
      </form>
      <div className="review-list-header">
        <div><h3 data-faq-heading tabIndex={-1}>Existing FAQs</h3>
          <p>Review drafts before publishing. Only published answers are available to visitors.</p></div>
      </div>
      <p className="review-feedback" role="status">{feedback}</p>
      {status === "error" && <div className="review-list-error">
        <p role="alert">Could not load FAQs. Retry loading the list to check the latest saved records.</p>
        <button className="button faq-secondary" disabled={busy} onClick={reload}>Retry</button>
      </div>}
      {status === "loading" && <p role="status">Loading FAQs…</p>}
      {status === "ready" && <>
        {faqs.length > 0 && <>
          <div className="faq-filters">
            <label>Search questions and answers
              <input className="input" type="search" value={search} disabled={Boolean(draft)}
                onChange={event => setSearch(event.target.value)} />
            </label>
            <label>Publication status
              <select className="input" value={publication} disabled={Boolean(draft)}
                onChange={event => setPublication(event.target.value)}>
                <option value="all">All</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </label>
          </div>
          <p role="status">Showing {matches.length} of {faqs.length} FAQs</p>
        </>}
        {faqs.filter(published).length === 1 && <div className="review-note">
          <p>Your first FAQ is published.</p>
          <button type="button" className="button faq-secondary" onClick={openFloatingScript}>Get floating widget script</button>
        </div>}
        {faqs.length === 0 ? (
          <div className="empty-state review-empty">
            <h3>No FAQs yet</h3>
            <p>No FAQs yet. Add your first one above!</p>
          </div>
        ) : matches.length === 0 ? (
          <div className="empty-state review-empty">
            <p>No FAQs match these filters.</p>
            <button className="button faq-secondary" onClick={() => { setSearch(""); setPublication("all"); }}>Clear filters</button>
          </div>
        ) : <ul className="faq-list">
          {matches.map(faq => {
            const id = faq._id;
            const error = rowErrors[id];
            const errorId = "faq-error-" + id;
            const editing = draft?._id === id;
            const action = pending(id);
            const context = label => label + " FAQ: " + faq.question;
            return <li key={id} data-faq-id={id} className="faq-item review-card">
              <div className="review-card-heading">
                <h4 className="faq-question">{faq.question}</h4>
                <StatusBadge faq={faq} />
              </div>
              {editing ? <form className="faq-editor review-editor" onSubmit={event => handleSave(event, faq)} aria-label={context("Edit")}>
                <p className="review-helper">{published(faq) ? "Saving changes keeps this FAQ published." : "Saving changes keeps this FAQ a draft."}</p>
                <label>Question<input className="input" value={draft.question} required readOnly={saving(id)}
                  aria-invalid={editQuestionError ? "true" : undefined}
                  aria-describedby={editQuestionError ? "edit-question-limit-" + id : undefined}
                  data-edit-question onChange={event => setDraft({ ...draft, question: event.target.value })} /></label>
                {editQuestionError && <p id={"edit-question-limit-" + id} role="alert">{editQuestionError}</p>}
                <div className="review-field">
                  <label htmlFor={"edit-answer-" + id}>Answer</label>
                  <textarea id={"edit-answer-" + id} className="input" value={draft.answer} required readOnly={saving(id)}
                    aria-invalid={editAnswerError ? "true" : undefined}
                    aria-describedby={editAnswerError ? "edit-answer-limit-" + id : undefined}
                    onChange={event => setDraft({ ...draft, answer: event.target.value })} />
                </div>
                {editAnswerError && <p id={"edit-answer-limit-" + id} role="alert">{editAnswerError}</p>}
                {error && <p id={errorId} role="alert" tabIndex={-1}>{error.message}</p>}
                {saving(id) && <p className="review-progress" role="status">Saving changes…</p>}
                <div className="faq-actions">
                  <button className="button" disabled={busy || !draft.question.trim() || !draft.answer.trim() || Boolean(editQuestionError || editAnswerError)}
                    aria-describedby={error ? errorId : undefined}>{saving(id) ? "Saving…" : "Save"}</button>
                  <button className="button faq-secondary" type="button" disabled={busy} onClick={event => {
                    move(rowSelector(id) + " [data-action=edit]", event.currentTarget.closest(".faq-item"), "[data-faq-heading]");
                    setDraft(null); clearRowError(id);
                  }}>Cancel</button>
                </div>
              </form> : <>
                <p className="faq-answer">{faq.answer}</p>
                {error && <p id={errorId} role="alert" tabIndex={-1}>{error.message}</p>}
                {action && <p className="review-progress" role="status">{{ publish: "Publishing…", unpublish: "Unpublishing…", delete: "Deleting…" }[action]}</p>}
                <div className="faq-actions">
                  <button type="button" className={published(faq) ? "button faq-secondary" : "button"}
                    data-action="publication" aria-label={context(published(faq) ? "Unpublish" : "Publish")}
                    aria-describedby={error ? errorId : undefined} disabled={busy || Boolean(draft)}
                    onClick={event => handlePublication(faq, event.currentTarget.closest(".faq-item"))}>
                    {action === "publish" ? "Publishing…" : action === "unpublish" ? "Unpublishing…" : published(faq) ? "Unpublish" : "Publish"}
                  </button>
                  <button type="button" className="button faq-secondary" data-action="edit" aria-label={context("Edit")}
                    disabled={busy || Boolean(draft)} onClick={event => {
                      move(rowSelector(id) + " [data-edit-question]", event.currentTarget.closest(".faq-item"));
                      setDraft({ ...faq }); clearRowError(id); setFeedback("");
                    }}>Edit</button>
                  <button type="button" className="button button-danger" aria-label={context("Delete")}
                    aria-describedby={error ? errorId : undefined} disabled={busy || Boolean(draft)}
                    onClick={event => handleDelete(faq, event.currentTarget.closest(".faq-item"))}>{action === "delete" ? "Deleting…" : "Delete"}</button>
                  {error && <button type="button" className="button faq-secondary" disabled={busy || Boolean(draft)}
                    aria-label={context("Check list for")} onClick={event => {
                      move("[data-faq-heading]", event.currentTarget.closest(".faq-item"));
                      clearRowError(id); reload();
                    }}>Check FAQ list</button>}
                </div>
              </>}
            </li>;
          })}
        </ul>}
      </>}
    </div>
  );
}
