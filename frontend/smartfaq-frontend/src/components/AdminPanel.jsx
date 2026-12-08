import { useEffect, useState } from "react";
import { getProtected, fetchFaqs, addFaq, updateFaq, setFaqPublication, deleteFaq } from "../api/adminApi";

export default function AdminPanel({ token, onLogout }) {
  const [message, setMessage] = useState("");
  const [faqs, setFaqs] = useState([]);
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
      await setFaqPublication(token, faq._id, !faq.published);
      setFaqs((items) => items.map((item) =>
        item._id === faq._id ? { ...item, published: !faq.published } : item
      ));
    } catch {
      setPublicationError("Could not update FAQ publication status. Please try again.");
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    const changes = { question: draft.question.trim(), answer: draft.answer.trim() };
    setSaving(true);
    setEditError("");
    try {
      await updateFaq(token, draft._id, changes);
      setFaqs((items) => items.map((item) =>
        item._id === draft._id ? { ...item, ...changes } : item
      ));
      setDraft(null);
    } catch {
      setEditError("Could not save this FAQ. Your edits are still here.");
    } finally {
      setSaving(false);
    }
  }

  async function loadFaqs() {
    try {
      const data = await fetchFaqs(token);
      setFaqs(data);
    } catch (error) {
      console.error("Error loading FAQs:", error);
    }
  }

  useEffect(() => {
    async function load() {
      try {
        const data = await getProtected(token);
        setMessage(data.message);
        loadFaqs();
      } catch (error) {
        console.error("Error loading protected data:", error);
      }
    }
    load();
  }, [token]);

  async function handleAdd() {
    if (!question.trim() || !answer.trim()) {
      alert("Please fill in both question and answer");
      return;
    }

    setLoading(true);
    try {
      await addFaq(token, { question: question.trim(), answer: answer.trim() });
      setQuestion("");
      setAnswer("");
      loadFaqs();
    } catch (error) {
      console.error("Error adding FAQ:", error);
      alert("Failed to add FAQ. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id) {
    if (!confirm("Are you sure you want to delete this FAQ?")) return;
    
    try {
      await deleteFaq(token, id);
      loadFaqs();
    } catch (error) {
      console.error("Error deleting FAQ:", error);
      alert("Failed to delete FAQ. Please try again.");
    }
  }

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h2>Admin Dashboard</h2>
          {message && <p style={{ color: "var(--text-secondary)", marginTop: "4px" }}>{message}</p>}
        </div>
        <button 
          className="button" 
          onClick={onLogout}
          style={{ background: "var(--bg-tertiary)", color: "var(--text-primary)" }}
        >
          🚪 Logout
        </button>
      </div>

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
