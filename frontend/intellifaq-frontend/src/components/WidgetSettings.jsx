import { useCallback, useEffect, useRef, useState } from "react";
import { useProjectEdits } from "../hooks/useProjectEdits";
import { fetchWidgetSettings, saveWidgetSettings } from "../api/adminApi";

import { serviceUrl } from "../api/serviceUrl";

function editable(settings) {
  return { title: settings.title, welcome: settings.welcome, accent: settings.accent, suggestions: settings.suggestions.join("\n") };
}

function widgetValues(form) {
  return { ...form, title: form.title.trim(), welcome: form.welcome.trim(),
    suggestions: form.suggestions.split("\n").map((item) => item.trim()).filter(Boolean) };
}

export default function WidgetSettings({ projectId, token, onAuthError }) {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const frame = useRef(null);
  const previewUrl = new URL(serviceUrl + "/widget/", window.location.href);
  previewUrl.search = new URLSearchParams({ project_id: projectId, preview_origin: window.location.origin });
  const widgetOrigin = previewUrl.origin;
  const updatePreview = useCallback(() => {
    if (form) frame.current?.contentWindow?.postMessage({
      type: "intellifaq:preview", projectId, settings: widgetValues(form)
    }, widgetOrigin);
  }, [form, projectId, widgetOrigin]);
  useEffect(updatePreview, [updatePreview]);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  useProjectEdits(Boolean(saving || (form && saved && JSON.stringify(form) !== JSON.stringify(saved))));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetchWidgetSettings(projectId).then((data) => {
      if (active) {
        const initial = editable(data);
        setForm(initial);
        setSaved(initial);
      }
    }).catch(() => { if (active) setStatus("Could not load widget settings."); });
    return () => { active = false; };
  }, [projectId, attempt]);

  function change(key, value) {
    setForm({ ...form, [key]: value });
    setStatus("");
  }

  async function save(event) {
    event.preventDefault();
    const values = widgetValues(form);
    const { suggestions } = values;
    if (suggestions.length > 5 || suggestions.some((s) => s.length > 200)) {
      setStatus("Use up to five questions, each 200 characters or fewer.");
      return;
    }
    setSaving(true);
    try {
      const persisted = editable(await saveWidgetSettings(token, projectId, values));
      setSaved(persisted);
      setForm(persisted);
      setStatus("Saved. Widgets will use these settings when reloaded.");
    } catch (error) {
      if (!onAuthError(error)) setStatus("Could not save settings. Your changes are still here.");
    } finally {
      setSaving(false);
    }
  }

  const dirty = Boolean(form && saved && JSON.stringify(form) !== JSON.stringify(saved));
  return <section className="embed-snippet settings-panel" aria-label="Widget settings">
    <div className="settings-panel-head">
      <div>
        <h3>Widget settings</h3>
        <p className="settings-sub">Changes take effect on host websites after saving and reloading the widget.</p>
      </div>
      {form && <span className={`publication-badge ${dirty ? "is-draft" : "is-published"}`}>
        {dirty ? "Unsaved changes" : "Saved"}
      </span>}
    </div>
    {form ? <form className="settings-grid" onSubmit={save}>
      <fieldset disabled={saving} className="settings-fields">
        <label>Widget title<input className="input" value={form.title} maxLength={80} placeholder="Use default title" onChange={(e) => change("title", e.target.value)} /></label>
        <label>Accent color<input type="color" value={form.accent} onChange={(e) => change("accent", e.target.value)} /></label>
        <label>Welcome message<textarea value={form.welcome} maxLength={300} placeholder="Use default greeting" onChange={(e) => change("welcome", e.target.value)} /></label>
        <label>Suggested questions (one per line)<textarea rows={4} value={form.suggestions} onChange={(e) => change("suggestions", e.target.value)} /></label>
        <div className="faq-actions">
          <button type="submit" className="button">{saving ? "Saving…" : "Save settings"}</button>
          <button type="button" className="button faq-secondary" disabled={!dirty} onClick={() => { setForm(saved); setStatus("Restored saved settings."); }}>Discard edits</button>
        </div>
      </fieldset>
      <section className="settings-preview" aria-label="Live widget preview">
        <h3>Live widget preview</h3>
        <p>Only you can see these edits until you save. Search is disabled in the preview.</p>
        <iframe title="Inline FAQ preview" ref={frame} src={previewUrl.href} onLoad={updatePreview} width="100%" height="340" />
      </section>
    </form> : status ? <button onClick={() => { setStatus(""); setAttempt(attempt + 1); }}>Retry</button> : <p>Loading settings…</p>}
    <p role="status">{status}</p>
  </section>;
}
