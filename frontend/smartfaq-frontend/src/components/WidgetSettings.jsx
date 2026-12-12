import { useEffect, useState } from "react";
import { fetchWidgetSettings, saveWidgetSettings } from "../api/adminApi";

export default function WidgetSettings({ projectId, token, onAuthError }) {
  const [form, setForm] = useState(null);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetchWidgetSettings(projectId).then((data) => {
      if (active) setForm({ title: data.title, welcome: data.welcome, accent: data.accent, suggestions: data.suggestions.join("\n") });
    }).catch(() => { if (active) setStatus("Could not load widget settings."); });
    return () => { active = false; };
  }, [projectId, attempt]);

  function change(key, value) {
    setForm({ ...form, [key]: value });
    setStatus("");
  }

  async function save(event) {
    event.preventDefault();
    const suggestions = form.suggestions.split("\n").map((s) => s.trim()).filter(Boolean);
    if (suggestions.length > 5 || suggestions.some((s) => s.length > 200)) {
      setStatus("Use up to five questions, each 200 characters or fewer.");
      return;
    }
    setSaving(true);
    try {
      await saveWidgetSettings(token, projectId, { ...form, suggestions });
      setStatus("Saved. Widgets will use these settings when reloaded.");
    } catch (error) {
      if (!onAuthError(error)) setStatus("Could not save settings. Your changes are still here.");
    } finally {
      setSaving(false);
    }
  }

  return <details className="embed-snippet">
    <summary>Widget settings</summary>
    {form ? <form onSubmit={save}>
      <fieldset disabled={saving}>
        <label>Widget title<input className="input" value={form.title} maxLength={80} placeholder="Use default title" onChange={(e) => change("title", e.target.value)} /></label>
        <label>Accent color<input type="color" value={form.accent} onChange={(e) => change("accent", e.target.value)} /></label>
        <label>Welcome message<textarea value={form.welcome} maxLength={300} placeholder="Use default greeting" onChange={(e) => change("welcome", e.target.value)} /></label>
        <label>Suggested questions (one per line)<textarea rows={4} value={form.suggestions} onChange={(e) => change("suggestions", e.target.value)} /></label>
        <button type="submit" className="button faq-secondary">{saving ? "Saving…" : "Save settings"}</button>
      </fieldset>
    </form> : status ? <button onClick={() => { setStatus(""); setAttempt(attempt + 1); }}>Retry</button> : <p>Loading settings…</p>}
    <p role="status">{status}</p>
  </details>;
}
