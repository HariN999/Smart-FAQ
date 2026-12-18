import { useEffect, useState } from "react";
import { adminLogin } from "../api/adminApi";

export default function AdminLogin({ onLogin, sessionMessage = "", onDismissSessionMessage }) {
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  useEffect(() => {
    if (!sessionMessage || !onDismissSessionMessage) return;
    const timer = setTimeout(onDismissSessionMessage, 5000);
    return () => clearTimeout(timer);
  }, [sessionMessage, onDismissSessionMessage]);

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
    <form className="card admin-login" onSubmit={handleLogin}>
      <h2>Admin sign in</h2>
      <label>
        Username
        <input name="username" autoComplete="username" required onChange={clearFeedback} />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required onChange={clearFeedback} />
      </label>
      {feedback && <p role="alert">{feedback}</p>}
      <button type="submit" className="button" disabled={loading}>
        {loading ? "Signing in…" : "Sign in"}
      </button>
      <details>
        <summary>Forgot credentials?</summary>
        <p>Installation owners can reset access from the terminal. Follow the <a href="https://github.com/HariN999/Smart-FAQ/blob/main/docs/admin-recovery.md" target="_blank" rel="noreferrer">administrator recovery guide</a>.</p>
      </details>
    </form>
  );
}
