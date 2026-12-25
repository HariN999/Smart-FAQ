import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { serviceUrl } from "../api/serviceUrl";
import { WIDGET_ACCENT_PRESETS, buildEmbedSnippet, buildStandaloneUrl, contrastForeground, isLocalOrigin } from "../api/snippets";
import { toWidgetPayload } from "../hooks/useProjectWidgetSettings";

const FRAMEWORKS = [
  { id: "html", label: "HTML" },
  { id: "react", label: "React" },
  { id: "nextjs", label: "Next.js" },
];

function ChatBubbleIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-6 4v-4a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3Z" />
      <path d="M8 9h8m-8 4h5" />
    </svg>
  );
}

export default function IntegrationExperience({
  project,
  projectId,
  publicOrigin,
  mode,
  setMode,
  widgetSettings,
}) {
  const { form, dirty, saving, loadError, feedback, change, save, reset, retry } = widgetSettings;
  const [framework, setFramework] = useState("html");
  const [floatOpen, setFloatOpen] = useState(true);
  const [copyStatus, setCopyStatus] = useState(null);
  const [urlCopyStatus, setUrlCopyStatus] = useState(null);
  const frameRef = useRef(null);
  const tabRefs = useRef([]);
  const snippetId = useId();
  const standaloneId = useId();
  const tabPanelId = useId();

  // Always load preview iframe from the active service origin so configuring a different
  // public_widget_origin never triggers cross-origin requests from the admin dashboard.
  const previewSrc = useMemo(() => {
    const url = new URL(`${serviceUrl}/widget/`, window.location.href);
    const params = { project_id: projectId, preview_origin: window.location.origin };
    if (mode === "floating") params.floating = "1";
    url.search = new URLSearchParams(params);
    return url;
  }, [projectId, mode]);

  const previewOrigin = previewSrc.origin;
  const syncPreview = useCallback(() => {
    if (!form) return;
    frameRef.current?.contentWindow?.postMessage(
      { type: "intellifaq:preview", projectId, settings: toWidgetPayload(form) },
      previewOrigin,
    );
  }, [form, projectId, previewOrigin]);

  useEffect(syncPreview, [syncPreview, mode, floatOpen]);

  useEffect(() => {
    if (mode !== "floating" || !floatOpen) return undefined;
    const onMessage = (event) => {
      if (event.origin === previewOrigin && event.source === frameRef.current?.contentWindow && event.data === "intellifaq:minimize") {
        setFloatOpen(false);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [mode, floatOpen, previewOrigin]);

  const snippet = useMemo(
    () => buildEmbedSnippet({ widgetOrigin: publicOrigin, projectId, mode, framework }),
    [publicOrigin, projectId, mode, framework],
  );
  const standaloneUrl = useMemo(
    () => buildStandaloneUrl({ widgetOrigin: publicOrigin, projectId }),
    [publicOrigin, projectId],
  );
  const usesLocalOrigin = useMemo(() => isLocalOrigin(publicOrigin), [publicOrigin]);

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopyStatus({ snippet, message: "Copied." });
    } catch {
      setCopyStatus({ snippet, message: "Select the embed code and copy it manually." });
    }
  }

  async function copyStandaloneUrl() {
    try {
      await navigator.clipboard.writeText(standaloneUrl);
      setUrlCopyStatus({ url: standaloneUrl, message: "Copied." });
    } catch {
      setUrlCopyStatus({ url: standaloneUrl, message: "Select the URL and copy it manually." });
    }
  }

  function handleTabKeyDown(event, index) {
    const count = FRAMEWORKS.length;
    let next = null;
    if (event.key === "ArrowRight") next = (index + 1) % count;
    else if (event.key === "ArrowLeft") next = (index - 1 + count) % count;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    if (next !== null) {
      event.preventDefault();
      setFramework(FRAMEWORKS[next].id);
      tabRefs.current[next]?.focus();
    }
  }

  const accent = form?.accent || "#1a4d52";
  const onAccent = contrastForeground(accent);
  const displayTitle = form?.title?.trim() || "Website FAQ";
  const snippetLabel = `${FRAMEWORKS.find((f) => f.id === framework)?.label} ${mode === "floating" ? "floating" : "inline"} snippet (escaped)`;
  const helperNote = framework === "nextjs"
    ? "Deploy once, embed once. Use this Client Component in the App Router so client navigation unmounts cleanly."
    : framework === "react"
      ? "Deploy once, embed once. Cleanup invokes intellifaqUnmount?.() so routes never mount duplicate launchers."
      : "Ordinary FAQ and appearance updates apply automatically without editing your host website.";

  return (
    <section className="integration-studio" aria-label="Integration">
      <div className="integration-head">
        <div>
          <h3>Integration &amp; Widget Preview</h3>
          <p className="integration-sub">
            {project.name} (<code>{projectId}</code>) · Preview interactions never write to the unanswered-question inbox.
          </p>
        </div>
        {form && (
          <span className={`publication-badge ${dirty ? "is-draft" : "is-published"}`}>
            {dirty ? "Unsaved changes" : "Saved"}
          </span>
        )}
      </div>

      <div className="integration-grid">
        <div className="integration-controls">
          <div className="integration-field">
            <span className="integration-label" id={`${snippetId}-mode`}>Integration mode</span>
            <div className="mode-seg" role="group" aria-labelledby={`${snippetId}-mode`}>
              <button
                type="button"
                aria-pressed={mode === "floating"}
                onClick={() => { setMode("floating"); setCopyStatus(null); }}
              >
                Floating button
              </button>
              <button
                type="button"
                aria-pressed={mode === "inline"}
                onClick={() => { setMode("inline"); setCopyStatus(null); }}
              >
                Inline embed
              </button>
            </div>
          </div>

          {form ? (
            <form className="integration-form" onSubmit={save}>
              <fieldset disabled={saving} className="integration-fieldset">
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
                <label>
                  Welcome message
                  <input
                    className="input"
                    value={form.welcome}
                    maxLength={300}
                    placeholder="Use default greeting"
                    onChange={(e) => change("welcome", e.target.value)}
                  />
                </label>
                <label>
                  Suggested questions (one per line, max 5)
                  <textarea
                    rows={3}
                    value={form.suggestions}
                    onChange={(e) => change("suggestions", e.target.value)}
                  />
                </label>
                <div className="integration-field">
                  <span className="integration-label">
                    Widget accent <span className="integration-muted">(independent of admin theme)</span>
                  </span>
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
                    <label className="swatch-picker">
                      <span className="sr-only">Custom accent color</span>
                      <input
                        type="color"
                        value={form.accent}
                        onChange={(e) => change("accent", e.target.value)}
                      />
                    </label>
                    <code className="swatch-hex">{form.accent.toUpperCase()}</code>
                  </div>
                </div>
              </fieldset>

              <div className="integration-savebar">
                <span className="integration-note">
                  {dirty ? "Preview reflects unsaved changes; live widget unchanged." : "Matches saved project settings."}
                </span>
                <div className="integration-save-btns">
                  <button type="button" className="button faq-secondary" disabled={!dirty || saving} onClick={reset}>
                    Reset
                  </button>
                  <button type="submit" className="button" disabled={!dirty || saving}>
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
              {feedback && <p className="integration-feedback" role="status">{feedback}</p>}
            </form>
          ) : loadError ? (
            <div className="integration-load-state" role="alert">
              <p>Could not load widget settings.</p>
              <button type="button" className="button faq-secondary" onClick={retry}>Retry</button>
            </div>
          ) : (
            <p className="integration-muted" role="status">Loading widget settings…</p>
          )}

          <div className="snippet-box">
            <div className="snippet-tabs" role="tablist" aria-label="Integration framework">
              {FRAMEWORKS.map((item, index) => (
                <button
                  key={item.id}
                  ref={(el) => { tabRefs.current[index] = el; }}
                  type="button"
                  role="tab"
                  aria-selected={framework === item.id}
                  aria-controls={tabPanelId}
                  tabIndex={framework === item.id ? 0 : -1}
                  onClick={() => { setFramework(item.id); setCopyStatus(null); }}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div id={tabPanelId} role="tabpanel" className="snippet-panel">
              <div className="snippet-head">
                <label htmlFor={snippetId}>{snippetLabel}</label>
                <button type="button" className="button faq-secondary snippet-copy-btn" onClick={copySnippet}>
                  Copy code
                </button>
              </div>
              <textarea
                id={snippetId}
                className="snippet-code"
                readOnly
                rows={framework === "html" ? 3 : 8}
                value={snippet}
                onFocus={(e) => e.target.select()}
              />
              <div className="snippet-foot">
                <span className="integration-muted">{helperNote}</span>
                <span role="status" className="snippet-copy-status">
                  {copyStatus?.snippet === snippet ? copyStatus.message : ""}
                </span>
              </div>
            </div>
          </div>

          <div className="standalone-url-box">
            <div className="snippet-head">
              <label htmlFor={standaloneId}>Standalone widget URL</label>
              <button type="button" className="button faq-secondary snippet-copy-btn" onClick={copyStandaloneUrl}>
                Copy URL
              </button>
            </div>
            <input
              id={standaloneId}
              className="input standalone-url-input"
              type="text"
              readOnly
              value={standaloneUrl}
              onFocus={(e) => e.target.select()}
            />
            <div className="snippet-foot">
              <span className="integration-muted">Direct link to this project’s full-page FAQ search.</span>
              <span role="status" className="snippet-copy-status">
                {urlCopyStatus?.url === standaloneUrl ? urlCopyStatus.message : ""}
              </span>
            </div>
          </div>

          {usesLocalOrigin && (
            <div className="local-origin-warning" role="note">
              <strong>Local address detected.</strong> Generated URLs point to <code>{publicOrigin}</code>, which only works on this computer. Configure a public HTTPS origin (<code>INTELLIFAQ_PUBLIC_WIDGET_ORIGIN</code>) before embedding on a live website for remote visitors.
            </div>
          )}
        </div>

        <section className="sim-column" aria-label="Simulated customer website preview">
          <div className="sim-toolbar">
            <span className="integration-muted">Simulated customer website</span>
            {mode === "floating" && (
              <button
                type="button"
                className="button faq-secondary sim-toggle-btn"
                onClick={() => setFloatOpen((open) => !open)}
              >
                {floatOpen ? "Close floating widget" : "Open floating widget"}
              </button>
            )}
          </div>

          <div className="sim-site">
            <div className="sim-urlbar">
              <span>https://your-website.example/getting-started</span>
              <span>{mode === "floating" ? "Floating overlay" : "Inline content embed"}</span>
            </div>
            <div className="sim-host-nav">
              <strong>Example Docs</strong>
              <span>Guides · Help · Status</span>
            </div>
            <div className="sim-host-body">
              <h4>Getting started</h4>
              <p>
                {mode === "floating"
                  ? "Install the script once before the closing body tag. The floating launcher overlays the page without shifting your layout."
                  : "Place the iframe inside your content area. It adapts cleanly to the available width on desktop and mobile."}
              </p>
              <div className="sim-skel" aria-hidden="true" />
              <div className="sim-skel sim-skel-short" aria-hidden="true" />

              {mode === "inline" && (
                <div className="sim-inline-slot">
                  <iframe
                    key="inline"
                    ref={frameRef}
                    title="Inline widget preview"
                    src={previewSrc.href}
                    onLoad={syncPreview}
                    className="sim-inline-frame"
                  />
                </div>
              )}

              <p className="sim-host-copy-2">
                Need help with setup or configuration? Search administrator-approved published answers anytime.
              </p>
              <div className="sim-skel sim-skel-short" aria-hidden="true" />
            </div>

            {mode === "floating" && !floatOpen && (
              <button
                type="button"
                className="sim-float-launcher"
                style={{ background: accent, color: onAccent }}
                aria-label="Open floating widget preview"
                onClick={() => setFloatOpen(true)}
              >
                <ChatBubbleIcon />
              </button>
            )}

            {mode === "floating" && floatOpen && (
              <div className="sim-float-panel" role="dialog" aria-label={displayTitle}>
                <div className="sim-float-head" style={{ background: accent, color: onAccent }}>
                  <strong className="sim-float-title">{displayTitle}</strong>
                  <div className="sim-float-actions">
                    <button
                      type="button"
                      className="sim-float-iconbtn"
                      style={{ color: onAccent }}
                      aria-label="Minimize floating preview"
                      onClick={() => setFloatOpen(false)}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      className="sim-float-iconbtn"
                      style={{ color: onAccent }}
                      aria-label="Close floating preview"
                      onClick={() => setFloatOpen(false)}
                    >
                      ×
                    </button>
                  </div>
                </div>
                <iframe
                  key="floating"
                  ref={frameRef}
                  title="Floating widget preview"
                  src={previewSrc.href}
                  onLoad={syncPreview}
                  className="sim-float-frame"
                />
              </div>
            )}
          </div>
          <p className="sim-caption">
            Live widget iframe rendered directly from your IntelliFAQ service. Search is disabled in preview so test edits never pollute your unanswered-question inbox.
          </p>
        </section>
      </div>
    </section>
  );
}
