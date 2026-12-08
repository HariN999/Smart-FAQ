import { useState } from "react";
import { adminLogin } from "../api/adminApi";

export default function AdminLogin({ onLogin }) {
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const handleLogin = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setLoading(true);
    try {
      const data = await adminLogin(form.get("username"), form.get("password"));
      localStorage.setItem("token", data.access_token);
      onLogin(data.access_token);
    } catch {
      setError("Login failed. Check your credentials and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="card admin-login" onSubmit={handleLogin}>
      <h2>Admin sign in</h2>
      <label>
        Username
        <input name="username" autoComplete="username" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="button" disabled={loading}>
        {loading ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
