import WidgetSettings from "./WidgetSettings";
import InboxItem from "./InboxItem";
import { Fragment, useCallback, useEffect, useState } from "react";
import { AdminAuthError, fetchUnansweredQuestions, fetchProjects, createProject, fetchFaqs, addFaq, updateFaq, setFaqPublication, deleteFaq } from "../api/adminApi";

import { serviceUrl } from "../api/serviceUrl.js";

const sections = ["Overview", "FAQs", "Unanswered questions", "Integration", "Settings"];

export default function AdminPanel({ token, onLogout }) {
  const [section, setSection] = useState("Overview");
  const [listAttempt, setListAttempt] = useState(0);
  const [faqRevision, setFaqRevision] = useState(0);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const handleAuthError = useCallback((err) => {
    if (err instanceof AdminAuthError) {
      onLogout(err.message);
      return true;
    }
    return false;
  }, [onLogout]);

  useEffect(() => {
    let active = true;
    fetchProjects(token).then((items) => {
      if (!active) return;
      setProjects(items);
      setProjectId((items.find((p) => p._id === "default") ?? items[0])?._id ?? "");
    }).catch((err) => {
      if (!active || handleAuthError(err)) return;
      setError("Could not load projects.");
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [token, handleAuthError, listAttempt]);

  async function handleCreate(event) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const project = await createProject(token, name.trim());
      setProjects((items) => [...items, project]);
      setProjectId(project._id);
      setName("");
    } catch (err) {
      if (handleAuthError(err)) return;
      setError("Could not create the project. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="project-header">
        <h2>Admin Dashboard</h2>
        <button className="button faq-secondary" onClick={() => onLogout()}>Logout</button>
      </div>
      <div className="project-controls">
        <label>Website project
          <select className="input" value={projectId} disabled={busy || !projects.length}
            onChange={(event) => setProjectId(event.target.value)}>
            {!projects.length && <option value="">No projects loaded</option>}
            {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </label>
        {(section === "Overview" || !projectId) && <form onSubmit={handleCreate}>
          <label>New project name
            <input className="input" value={name} required onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="button" disabled={busy || !name.trim()}>Create project</button>
        </form>}
      </div>
      {busy && <p role="status">Loading project…</p>}
      {error && <p role="alert">{error} {!projects.length && <button type="button" onClick={() => {
        setError("");
        setBusy(true);
        setListAttempt(value => value + 1);
      }}>Retry loading projects</button>}</p>}
      {!busy && !error && !projects.length && <p>Create your first website project to manage its FAQs.</p>}
      {projectId && (
        <Fragment key={projectId}>
          <nav className="dashboard-nav" aria-label="Project sections">
            {sections.map(item => (
              <button key={item} type="button" aria-current={section === item ? "page" : undefined}
                onClick={() => setSection(item)}>{item}</button>
            ))}
          </nav>
          {section === "Overview" && <section aria-label="Project overview">
            <h3>{projects.find(project => project._id === projectId)?.name}</h3>
            <p>Project ID <code>{projectId}</code></p>
            <p>Manage published answers in FAQs, review visitor questions in Unanswered questions, and copy this website’s widget code from Integration.</p>
          </section>}
          <div hidden={section !== "FAQs"}>
            <ProjectFaqs inboxRevision={faqRevision} token={token} projectId={projectId} onAuthError={handleAuthError} />
          </div>
          <div hidden={section !== "Unanswered questions"}>
            <QuestionInbox onDraftCreated={() => setFaqRevision(v => v + 1)} token={token} projectId={projectId} onAuthError={handleAuthError} />
          </div>
          <div hidden={section !== "Integration"}>
            <EmbedSnippet projectId={projectId} title={projects.find(project => project._id === projectId)?.name} />
          </div>
          <div hidden={section !== "Settings"}>
            <WidgetSettings projectId={projectId} token={token} onAuthError={handleAuthError} />
          </div>
        </Fragment>
      )}
    </div>
  );
}

function escapeAttribute(value) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function EmbedSnippet({ projectId, title }) {
  const [feedback, setFeedback] = useState("");
  const [mode, setMode] = useState("floating");
  const src = `${serviceUrl}/widget/?project_id=${encodeURIComponent(projectId)}`;
  const snippet = mode === "floating"
    ? `<script async src="${serviceUrl}/widget/loader.js?v=2" data-project-id="${escapeAttribute(projectId)}" data-title="${escapeAttribute(title || "Website FAQ")}"></script>`
    : `<iframe src="${src}" title="Website FAQ" width="100%" height="300" loading="lazy"></iframe>`;

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(snippet);
      setFeedback("Copied.");
    } catch {
      setFeedback("Select the embed code and copy it manually.");
    }
  }

  return (
    <section className="embed-snippet" aria-label="Integration">
      <h3>Embed on your website</h3>
      <label>Display
        <select className="input" value={mode} onChange={(event) => {
          setMode(event.target.value);
          setFeedback("");
        }}>
          <option value="floating">Floating button</option>
          <option value="inline">Inline FAQ</option>
        </select>
      </label>
      <label>{mode === "floating"
        ? "Paste once before the closing body tag."
        : "Paste where you want the FAQ to appear."}
        <textarea readOnly rows={3} value={snippet} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className="button faq-secondary" onClick={copySnippet}>Copy code</button>
      <span role="status">{feedback}</span>
    </section>
  );
}

function QuestionInbox({ token, projectId, onAuthError, onDraftCreated }) {
  const [questions, setQuestions] = useState([]);
  const [status, setStatus] = useState("loading");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    fetchUnansweredQuestions(token, projectId).then((items) => {
      if (active) {
        setQuestions(items);
        setStatus("ready");
      }
    }).catch((err) => {
      if (active && !onAuthError(err)) setStatus("error");
    });
    return () => { active = false; };
  }, [token, projectId, revision, onAuthError]);

  function refresh() {
    setStatus("loading");
    setRevision((value) => value + 1);
  }

  return (
    <section aria-label="Unanswered questions">
      <hr className="divider" />
      <div className="project-header">
        <h3>Unanswered questions</h3>
        <button className="button faq-secondary" disabled={status === "loading"} onClick={refresh}>Refresh</button>
      </div>
      {status === "loading" && <p role="status">Loading questions…</p>}
      {status === "error" && <p role="alert">Could not load unanswered questions. Try Refresh.</p>}
      {status === "ready" && (questions.length ? (
        <ul className="faq-list">
          {questions.map((item) => (
            <InboxItem key={item.id} item={item} token={token} projectId={projectId}
              onAuthError={onAuthError} onReviewed={(action) => {
                setQuestions((items) => items.filter((row) => row.id !== item.id));
                if (action === "draft") onDraftCreated();
              }} />
          ))}
        </ul>
      ) : <p>No unanswered questions for this project yet.</p>)}
    </section>
  );
}

function ProjectFaqs({ token, projectId, onAuthError, inboxRevision }) {
  const [faqs, setFaqs] = useState(null);
  const [listError, setListError] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);

  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [publicationError, setPublicationError] = useState("");

  async function handlePublicationToggle(faq) {
    setPublicationError("");
    try {
      await setFaqPublication(token, projectId, faq._id, !faq.published);
      setFaqs((items) => items.map((item) =>
        item._id === faq._id ? { ...item, published: !faq.published } : item
      ));
    } catch (err) {
      if (onAuthError(err)) return;
      setPublicationError("Could not update FAQ publication status. Please try again.");
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    const changes = { question: draft.question.trim(), answer: draft.answer.trim() };
    setSaving(true);
    setEditError("");
    try {
      await updateFaq(token, projectId, draft._id, changes);
      setFaqs((items) => items.map((item) =>
        item._id === draft._id ? { ...item, ...changes } : item
      ));
      setDraft(null);
    } catch (err) {
      if (onAuthError(err)) return;
      setEditError("Could not save this FAQ. Your edits are still here.");
    } finally {
      setSaving(false);
    }
  }

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    fetchFaqs(token, projectId).then((items) => {
      if (active) {
        setFaqs(items);
        setListError("");
      }
    }).catch((err) => {
      if (!active || onAuthError(err)) return;
      setListError("Could not load FAQs.");
    });
    return () => { active = false; };
  }, [token, projectId, revision, inboxRevision, onAuthError]);

  async function handleAdd() {
    if (!question.trim() || !answer.trim()) {
      alert("Please fill in both question and answer");
      return;
    }

    setLoading(true);
    try {
      await addFaq(token, projectId, { question: question.trim(), answer: answer.trim() });
      setQuestion("");
      setAnswer("");
      setRevision((value) => value + 1);
    } catch (error) {
      if (onAuthError(error)) return;
      console.error("Error adding FAQ:", error);
      alert("Failed to add FAQ. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id) {
    if (!confirm("Are you sure you want to delete this FAQ?")) return;
    
    try {
      await deleteFaq(token, projectId, id);
      setRevision((value) => value + 1);
    } catch (error) {
      if (onAuthError(error)) return;
      console.error("Error deleting FAQ:", error);
      alert("Failed to delete FAQ. Please try again.");
    }
  }

  if (listError) return <p role="alert">{listError} <button onClick={() => setRevision((v) => v + 1)}>Retry</button></p>;
  if (!faqs) return <p role="status">Loading FAQs…</p>;

  return (
    <div>
      <hr className="divider" />

      <h3>➕ Add New FAQ</h3>

      <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "24px" }}>
        <input
          className="input"
          style={{ 
            background: "var(--bg-secondary)", 
            padding: "14px 16px",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)"
          }}
          placeholder="Question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />

        <textarea
          className="input"
          style={{ 
            background: "var(--bg-secondary)", 
            padding: "14px 16px",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)",
            minHeight: "100px",
            fontFamily: "inherit",
            resize: "vertical"
          }}
          placeholder="Answer"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />

        <button 
          className="button" 
          onClick={handleAdd}
          disabled={loading || !question.trim() || !answer.trim()}
          style={{ alignSelf: "flex-start" }}
        >
          {loading ? "Adding..." : "✅ Add FAQ"}
        </button>
      </div>

      <h3 style={{ marginTop: "40px", marginBottom: "16px" }}>
        📚 Existing FAQs ({faqs.length})
      </h3>
      {publicationError && <p role="alert">{publicationError}</p>}

      {faqs.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">📭</div>
          <p>No FAQs yet. Add your first one above!</p>
        </div>
      ) : (
        <ul className="faq-list">
          {faqs.map((faq) => draft?._id === faq._id ? (
            <li key={faq._id} className="faq-item">
              <form className="faq-editor" onSubmit={handleSave}>
                <fieldset disabled={saving}>
                  <label>Question
                    <input className="input" value={draft.question} required
                      onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
                  </label>
                  <label>Answer
                    <textarea className="input" value={draft.answer} required
                      onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
                  </label>
                  <div className="faq-actions">
                    <button className="button" disabled={!draft.question.trim() || !draft.answer.trim()}>
                      {saving ? "Saving…" : "Save"}
                    </button>
                    <button className="button faq-secondary" type="button" onClick={() => setDraft(null)}>Cancel</button>
                  </div>
                </fieldset>
                {editError && <p role="alert">{editError}</p>}
              </form>
            </li>
          ) : (
            <li key={faq._id} className="faq-item">
              <div className="faq-copy">
                <div className="faq-question">{faq.question}</div>
                <p>{faq.published ? "Published" : "Draft"}</p>
                <p className="faq-answer">{faq.answer}</p>
              </div>
              <div className="faq-actions">
                <button className="button faq-secondary" disabled={Boolean(draft)} onClick={() => handlePublicationToggle(faq)}>
                  {faq.published ? "Unpublish" : "Publish"}
                </button>
                <button className="button faq-secondary" disabled={Boolean(draft)} onClick={() => {
                  setDraft({ ...faq });
                  setEditError("");
                }}>Edit</button>
                <button className="button button-danger" onClick={() => handleDelete(faq._id)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
