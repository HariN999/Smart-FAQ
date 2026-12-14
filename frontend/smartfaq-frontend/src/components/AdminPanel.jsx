import WidgetSettings from "./WidgetSettings";
import InboxItem from "./InboxItem";
import { useCallback, useEffect, useState } from "react";
import { AdminAuthError, fetchUnansweredQuestions, fetchProjects, createProject, fetchFaqs, addFaq, updateFaq, setFaqPublication, deleteFaq } from "../api/adminApi";

import { serviceUrl } from "../api/serviceUrl.js";

const sections = ["Overview", "FAQs", "Unanswered questions", "Integration", "Settings"];

export default function AdminPanel({ token, onLogout }) {
  const [section, setSection] = useState("Overview");
  const [listAttempt, setListAttempt] = useState(0);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");
  const [listStatus, setListStatus] = useState("loading");
  const [creating, setCreating] = useState(false);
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
      setListStatus("ready");
      setProjectId((items.find((p) => p._id === "default") ?? items[0])?._id ?? "");
    }).catch((err) => {
      if (!active || handleAuthError(err)) return;
      setListStatus("error");
    });
    return () => { active = false; };
  }, [token, handleAuthError, listAttempt]);

  async function handleCreate(event) {
    event.preventDefault();
    if (listStatus !== "ready" || creating || !name.trim()) return;
    setCreating(true);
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
      setCreating(false);
    }
  }

  return (
    <div className="card">
      <div className="project-header">
        <h2>Admin Dashboard</h2>
        <button className="button faq-secondary" onClick={() => onLogout()}>Logout</button>
      </div>
      {listStatus === "ready" && !projects.length && <div>
        <h3>Create your first website project</h3>
        <p>Enter your website’s name below. Next you’ll add an answer, publish it and copy the widget script for that site.</p>
      </div>}
      <div className="project-controls">
        <label>Website project
          <select className="input" value={projectId} disabled={listStatus !== "ready" || creating || !projects.length}
            onChange={(event) => setProjectId(event.target.value)}>
            {!projects.length && <option value="">No projects loaded</option>}
            {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </label>
        {listStatus === "ready" && (section === "Overview" || !projectId) && <form onSubmit={handleCreate}>
          <label>New project name
            <input className="input" value={name} required onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="button" disabled={creating || !name.trim()}>Create project</button>
        </form>}
      </div>
      {listStatus === "loading" && <p role="status">Loading projects…</p>}
      {listStatus === "error" && <p role="alert">Could not load projects. <button type="button" onClick={() => {
        setListStatus("loading");
        setListAttempt(value => value + 1);
      }}>Retry loading projects</button></p>}
      {creating && <p role="status">Creating project…</p>}
      {error && <p role="alert">{error}</p>}
      {projectId && <ProjectWorkspace key={projectId} project={projects.find(item => item._id === projectId)}
        section={section} setSection={setSection} token={token} onAuthError={handleAuthError} />}
    </div>
  );
}

function useProjectList(fetchItems, token, projectId, onAuthError) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    fetchItems(token, projectId).then(rows => {
      if (active) {
        setItems(rows);
        setStatus("ready");
      }
    }).catch(error => {
      if (active && !onAuthError(error)) setStatus("error");
    });
    return () => { active = false; };
  }, [fetchItems, token, projectId, onAuthError, revision]);

  function reload() {
    setStatus("loading");
    setRevision(value => value + 1);
  }
  return { items, setItems, status, reload };
}

function OverviewCounts({ faqs, inbox }) {
  if (faqs.status === "error" || inbox.status === "error") {
    return <p role="alert">Could not load project counts. <button onClick={() => {
      if (faqs.status === "error") faqs.reload();
      if (inbox.status === "error") inbox.reload();
    }}>Retry counts</button></p>;
  }
  if (faqs.status === "loading" || inbox.status === "loading") return <p role="status">Loading project counts…</p>;
  const total = faqs.items.length;
  const published = faqs.items.filter(faq => faq.published !== false).length;
  const unresolved = inbox.items.length;
  return <>
    <dl className="overview-counts">
      <div><dt>Total FAQs</dt><dd>{total}</dd></div>
      <div><dt>Published FAQs</dt><dd>{published}</dd></div>
      <div><dt>Draft FAQs</dt><dd>{total - published}</dd></div>
      <div><dt>Unresolved question groups</dt><dd>{unresolved}</dd></div>
    </dl>
    {!total && <p>Open Manage FAQs to write your first question and answer. It will be saved as a draft.</p>}
    {total > 0 && !published && <p>Your drafts are saved. Open Manage FAQs to review an answer and publish it for visitors.</p>}
    {published === 1 && <p>Your widget can answer a published FAQ. Get the integration code to add it to your website.</p>}
  </>;
}

function ProjectWorkspace({ project, section, setSection, token, onAuthError }) {
  const projectId = project._id;
  const [embedMode, setEmbedMode] = useState("floating");
  function openFloatingScript() {
    setEmbedMode("floating");
    setSection("Integration");
  }
  const faqs = useProjectList(fetchFaqs, token, projectId, onAuthError);
  const inbox = useProjectList(fetchUnansweredQuestions, token, projectId, onAuthError);
  return <>
    <nav className="dashboard-nav" aria-label="Project sections">
      {sections.map(item => (
        <button key={item} type="button" aria-current={section === item ? "page" : undefined}
          onClick={() => setSection(item)}>{item}</button>
      ))}
    </nav>
    {section === "Overview" && <section aria-label="Project overview">
      <h3>{project.name}</h3>
      <p>Project ID <code>{projectId}</code></p>
      <OverviewCounts faqs={faqs} inbox={inbox} />
      <div className="dashboard-nav" aria-label="Project shortcuts">
        <button onClick={() => setSection("FAQs")}>Manage FAQs</button>
        <button onClick={() => setSection("Unanswered questions")}>Review unanswered questions</button>
        <button onClick={openFloatingScript}>Get integration code</button>
      </div>
    </section>}
    <div hidden={section !== "FAQs"}>
      <ProjectFaqs openFloatingScript={openFloatingScript} list={faqs} token={token} projectId={projectId} onAuthError={onAuthError} />
    </div>
    <div hidden={section !== "Unanswered questions"}>
      <QuestionInbox list={inbox} onDraftCreated={faqs.reload} token={token} projectId={projectId} onAuthError={onAuthError} />
    </div>
    <div hidden={section !== "Integration"}>
      <EmbedSnippet mode={embedMode} setMode={setEmbedMode} projectId={projectId} title={project.name} />
    </div>
    <div hidden={section !== "Settings"}>
      <WidgetSettings projectId={projectId} token={token} onAuthError={onAuthError} />
    </div>
  </>;
}

function escapeAttribute(value) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function EmbedSnippet({ projectId, title, mode, setMode }) {
  const [feedback, setFeedback] = useState(null);
  const src = `${serviceUrl}/widget/?project_id=${encodeURIComponent(projectId)}`;
  const snippet = mode === "floating"
    ? `<script async src="${serviceUrl}/widget/loader.js?v=2" data-project-id="${escapeAttribute(projectId)}" data-title="${escapeAttribute(title || "Website FAQ")}"></script>`
    : `<iframe src="${src}" title="Website FAQ" width="100%" height="300" loading="lazy"></iframe>`;

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(snippet);
      setFeedback({ snippet, message: "Copied." });
    } catch {
      setFeedback({ snippet, message: "Select the embed code and copy it manually." });
    }
  }

  return (
    <section className="embed-snippet" aria-label="Integration">
      <h3>Embed on your website</h3>
      <label>Display
        <select className="input" value={mode} onChange={(event) => {
          setMode(event.target.value);
          setFeedback(null);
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
      <span role="status">{feedback?.snippet === snippet && feedback.message}</span>
    </section>
  );
}

function QuestionInbox({ token, projectId, onAuthError, onDraftCreated, list }) {
  const { items: questions, setItems: setQuestions, status, reload: refresh } = list;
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

function ProjectFaqs({ token, projectId, onAuthError, list, openFloatingScript }) {
  const { items: faqs, setItems: setFaqs, status, reload } = list;
  const [search, setSearch] = useState("");
  const [publication, setPublication] = useState("all");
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
      reload();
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
      reload();
    } catch (error) {
      if (onAuthError(error)) return;
      console.error("Error deleting FAQ:", error);
      alert("Failed to delete FAQ. Please try again.");
    }
  }

  if (status === "error") return <p role="alert">Could not load FAQs. <button onClick={reload}>Retry</button></p>;
  if (status === "loading") return <p role="status">Loading FAQs…</p>;

  const query = search.trim().toLowerCase();
  const matches = faqs.filter(faq => {
    const state = faq.published === false ? "draft" : "published";
    return (publication === "all" || publication === state) &&
      (faq.question.toLowerCase().includes(query) || faq.answer.toLowerCase().includes(query));
  });

  return (
    <div>
      <hr className="divider" />

      <h3>➕ Add New FAQ</h3>
      {!faqs.length && <p>Write a question a visitor might ask and the answer you want them to receive.</p>}

      <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "24px" }}>
        <input
          className="input"
          style={{ 
            background: "var(--bg-secondary)", 
            padding: "14px 16px",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)"
          }}
          aria-label="New FAQ question"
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
          aria-label="New FAQ answer"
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
        📚 Existing FAQs
      </h3>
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
      {faqs.length > 0 && faqs.every(faq => faq.published === false) &&
        <p>Review a draft below, then choose Publish to make its answer available to visitors.</p>}
      {faqs.filter(faq => faq.published !== false).length === 1 && <div className="dashboard-nav">
        <span>Your first FAQ is published.</span>
        <button onClick={openFloatingScript}>Get floating widget script</button>
      </div>}
      {publicationError && <p role="alert">{publicationError}</p>}

      {faqs.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">📭</div>
          <p>No FAQs yet. Add your first one above!</p>
        </div>
      ) : matches.length === 0 ? (
        <div className="empty-state">
          <p>No FAQs match these filters.</p>
          <button className="button faq-secondary" onClick={() => {
            setSearch("");
            setPublication("all");
          }}>Clear filters</button>
        </div>
      ) : (
        <ul className="faq-list">
          {matches.map((faq) => draft?._id === faq._id ? (
            <li key={faq._id} className="faq-item">
              <form className="faq-editor" onSubmit={handleSave}>
                <fieldset disabled={saving}>
                  <label>Question
                    <input className="input" value={draft.question} required
                      onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
                  </label>
                  <div>
                    <label htmlFor="edit-faq-answer">Answer</label>
                    <textarea id="edit-faq-answer" className="input" value={draft.answer} required
                      onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
                  </div>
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
