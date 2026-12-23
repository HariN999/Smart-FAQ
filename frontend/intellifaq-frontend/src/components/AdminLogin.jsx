import { useState } from "react";
import { adminLogin } from "../api/adminApi";

export default function AdminLogin({ onLogin, sessionMessage = "", onDismissSessionMessage }) {
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const clearFeedback = () => {
    if (error) setError("");
    if (sessionMessage && onDismissSessionMessage) onDismissSessionMessage();
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    clearFeedback();
    setLoading(true);
    try {
      const data = await adminLogin(form.get("username"), form.get("password"));
      onLogin(data.access_token, data.expires_at);
    } catch (err) {
      setError(err.message === "Login temporarily unavailable"
        ? "Too many attempts. Wait one minute before trying again."
        : "Login failed. Check your credentials and try again.");
    } finally {
      setLoading(false);
    }
  };

  const feedback = error || sessionMessage;

  return (
    <form className="card admin-login" aria-labelledby="sign-in-heading" onSubmit={handleLogin}>
      <div className="admin-login-head">
        <h2 id="sign-in-heading">Sign in to IntelliFAQ</h2>
        <p>Manage website projects, published FAQs, and widget settings.</p>
      </div>
      <label>
        Username
        <input name="username" autoComplete="username" required onChange={clearFeedback} />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required onChange={clearFeedback} />
      </label>
      {feedback && <div>
        <p role="alert">{feedback}</p>
        {sessionMessage && !error && <button type="button" className="button faq-secondary" onClick={onDismissSessionMessage}>Dismiss message</button>}
      </div>}
      <button type="submit" className="button" disabled={loading}>
        {loading ? "Signing in…" : "Sign in"}
      </button>
      <details>
        <summary>Forgot credentials?</summary>
        <p>Installation owners can reset access from the terminal. Follow the <a href="https://github.com/HariN999/intellifaq/blob/main/docs/admin-recovery.md" target="_blank" rel="noreferrer">administrator recovery guide</a>.</p>
      </details>
    </form>
  );
}
