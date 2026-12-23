import { useCallback, useEffect, useId, useRef, useState } from "react";
import { deleteProject } from "../api/adminApi";

export default function DeleteProjectSection({ project, token, onAuthError, onDeleted, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const triggerRef = useRef(null);
  const inputRef = useRef(null);
  const submittingRef = useRef(false);
  const headingId = useId();
  const descId = useId();
  const inputId = useId();

  const closeDialog = useCallback(() => {
    if (submittingRef.current) return;
    setOpen(false);
    setConfirmation("");
    setError("");
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !submittingRef.current) {
        event.preventDefault();
        closeDialog();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, closeDialog]);

  function openDialog() {
    setConfirmation("");
    setError("");
    setOpen(true);
  }

  const confirmed = confirmation.trim() === project.name.trim();

  async function handleConfirm(event) {
    event.preventDefault();
    if (!confirmed || submittingRef.current) return;
    submittingRef.current = true;
    setDeleting(true);
    setError("");
    try {
      await deleteProject(token, project._id);
      submittingRef.current = false;
      setDeleting(false);
      setOpen(false);
      onDeleted(project);
    } catch (failure) {
      submittingRef.current = false;
      setDeleting(false);
      if (onAuthError(failure)) return;
      if (failure.message === "Request failed (404)") {
        setError("This project could not be found. Refresh the page to sync your project list.");
      } else {
        setError("Could not delete this project. No project record was removed if the operation failed early; you can safely try again.");
      }
    }
  }

  return (
    <section className="danger-zone" aria-labelledby={headingId}>
      <div className="danger-zone-copy">
        <h3 id={headingId}>Delete project</h3>
        <p>
          Permanently remove <strong>{project.name}</strong> and all associated FAQs, embeddings, unanswered questions, and widget settings. This cannot be undone.
        </p>
      </div>
      <button
        ref={triggerRef}
        type="button"
        className="button button-danger danger-zone-btn"
        disabled={disabled || deleting}
        onClick={openDialog}
      >
        Delete project
      </button>

      {open && (
        <div className="modal-backdrop" role="presentation" onClick={closeDialog}>
          <div
            className="modal-dialog card"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={`${headingId}-dialog`}
            aria-describedby={descId}
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id={`${headingId}-dialog`}>Delete “{project.name}”?</h3>
            <p id={descId}>
              This permanently deletes the following data for project <code>{project._id}</code>. Other projects are not affected.
            </p>
            <ul className="danger-list">
              <li>Project record and saved widget settings</li>
              <li>All FAQs (draft and published) and stored embeddings</li>
              <li>All unanswered-question records</li>
            </ul>
            <form className="danger-confirm-form" onSubmit={handleConfirm}>
              <label htmlFor={inputId}>
                Type <strong>{project.name}</strong> to confirm
              </label>
              <input
                ref={inputRef}
                id={inputId}
                className="input"
                type="text"
                autoComplete="off"
                value={confirmation}
                readOnly={deleting}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              {deleting && <p className="review-progress" role="status">Deleting project…</p>}
              {error && <p className="danger-error" role="alert">{error}</p>}
              <div className="modal-actions">
                <button
                  type="button"
                  className="button faq-secondary"
                  disabled={deleting}
                  onClick={closeDialog}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button-danger-solid"
                  disabled={!confirmed || deleting}
                >
                  {deleting ? "Deleting…" : "Delete project"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
