import { useCallback, useEffect, useRef } from "react";
import { serviceUrl } from "../api/serviceUrl";
import { WIDGET_ACCENT_PRESETS } from "../api/snippets";
import { toWidgetPayload } from "../hooks/useProjectWidgetSettings";

export default function WidgetSettings({ projectId, widgetSettings }) {
  const { form, dirty, saving, loadError, feedback, change, save, reset, retry } = widgetSettings;
  const frame = useRef(null);
  const previewUrl = new URL(serviceUrl + "/widget/", window.location.href);
  previewUrl.search = new URLSearchParams({ project_id: projectId, preview_origin: window.location.origin });
  const widgetOrigin = previewUrl.origin;

  const updatePreview = useCallback(() => {
    if (form) {
      frame.current?.contentWindow?.postMessage(
        { type: "intellifaq:preview", projectId, settings: toWidgetPayload(form) },
        widgetOrigin,
      );
    }
  }, [form, projectId, widgetOrigin]);
  useEffect(updatePreview, [updatePreview]);

  return (
    <section className="embed-snippet settings-panel" aria-label="Widget settings">
      <div className="settings-panel-head">
        <div>
          <h3>Widget settings</h3>
          <p className="settings-sub">Changes take effect on host websites after saving and reloading the widget.</p>
        </div>
        {form && (
          <span className={`publication-badge ${dirty ? "is-draft" : "is-published"}`}>
            {dirty ? "Unsaved changes" : "Saved"}
          </span>
        )}
      </div>
      {form ? (
        <form className="settings-grid" onSubmit={save}>
          <fieldset disabled={saving} className="settings-fields">
            <label>
              Widget title
              <input
                className="input"
                value={form.title}
                maxLength={80}
                placeholder="Use default title"
                onChange={(e) => change("title", e.target.value)}
              />
            </label>
            <div className="integration-field">
              <span className="integration-label">Accent presets</span>
              <div className="swatches">
                {WIDGET_ACCENT_PRESETS.map((preset) => {
                  const active = form.accent.toLowerCase() === preset.value.toLowerCase();
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      className={`swatch${active ? " is-active" : ""}`}
                      style={{ background: preset.value }}
                      aria-label={preset.label}
                      aria-pressed={active}
                      title={`${preset.label} (${preset.value.toUpperCase()})`}
                      onClick={() => change("accent", preset.value)}
                    />
                  );
                })}
                <code className="swatch-hex">{form.accent.toUpperCase()}</code>
              </div>
            </div>
            <label>
              Accent color
              <input
                type="color"
                value={form.accent}
                onChange={(e) => change("accent", e.target.value)}
              />
            </label>
            <label>
              Welcome message
              <textarea
                value={form.welcome}
                maxLength={300}
                placeholder="Use default greeting"
                onChange={(e) => change("welcome", e.target.value)}
              />
            </label>
            <label>
              Suggested questions (one per line)
              <textarea
                rows={4}
                value={form.suggestions}
                onChange={(e) => change("suggestions", e.target.value)}
              />
            </label>
            <div className="faq-actions">
              <button type="submit" className="button">{saving ? "Saving…" : "Save settings"}</button>
              <button type="button" className="button faq-secondary" disabled={!dirty} onClick={reset}>
                Discard edits
              </button>
            </div>
          </fieldset>
          <section className="settings-preview" aria-label="Live widget preview">
            <h3>Live widget preview</h3>
            <p>Only you can see these edits until you save. Search is disabled in the preview.</p>
            <iframe
              title="Inline FAQ preview"
              ref={frame}
              src={previewUrl.href}
              onLoad={updatePreview}
              width="100%"
              height="340"
            />
          </section>
        </form>
      ) : loadError ? (
        <button type="button" className="button faq-secondary" onClick={retry}>Retry</button>
      ) : (
        <p>Loading settings…</p>
      )}
      <p role="status">{feedback}</p>
    </section>
  );
}
