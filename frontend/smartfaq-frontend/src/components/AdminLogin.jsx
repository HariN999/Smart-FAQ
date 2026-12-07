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
      <div style={{ marginBottom: "24px" }}>
        <div style={{ 
          fontSize: "48px", 
          marginBottom: "16px",
          filter: "grayscale(1) opacity(0.6)"
        }}>
          🔐
        </div>
        <h2>Admin Access</h2>
        <p style={{ color: "var(--text-secondary)", marginTop: "8px" }}>
          Authenticate to manage FAQ content
        </p>
      </div>

      <label>Username <input name="username" autoComplete="username" required /></label>
      <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <button
        type="submit"
        className="button"
        disabled={loading}
        style={{ minWidth: "200px" }}
      >
        {loading ? "Authenticating..." : "🔑 Login as Admin"}
      </button>
    </form>
  );
}