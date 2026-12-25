export const WIDGET_ACCENT_PRESETS = [
  { label: "Mineral teal", value: "#1a4d52" },
  { label: "Charcoal", value: "#111111" },
  { label: "Cobalt", value: "#1d4ed8" },
  { label: "Terracotta", value: "#9a3412" },
];

export function escapeAttribute(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// Match the backend API and widget.js luminance threshold for legible text on any accent.
export function contrastForeground(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex ?? ""))) return "#ffffff";
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (luminance + 0.05) ** 2 > 0.0525 ? "#000000" : "#ffffff";
}

function normalizeOrigin(origin) {
  return String(origin ?? "").replace(/\/+$/, "");
}

export function buildStandaloneUrl({ widgetOrigin, projectId }) {
  const base = normalizeOrigin(widgetOrigin);
  return `${base}/widget/?project_id=${encodeURIComponent(String(projectId ?? ""))}`;
}

export function isLocalOrigin(url) {
  try {
    const base = typeof window !== "undefined" ? window.location.href : "http://localhost";
    const parsed = new URL(String(url ?? ""), base);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

// Embed snippets intentionally exclude editable appearance settings (title, accent, welcome,
// suggestions) so routine updates never require host websites to change or redeploy.
export function buildEmbedSnippet({ widgetOrigin, projectId, mode = "floating", framework = "html" }) {
  const base = normalizeOrigin(widgetOrigin);
  const id = String(projectId ?? "");
  const loaderUrl = `${base}/widget/loader.js?v=2`;
  const iframeSrc = `${base}/widget/?project_id=${encodeURIComponent(id)}`;

  if (framework === "html") {
    return mode === "floating"
      ? `<script async src="${escapeAttribute(loaderUrl)}" data-project-id="${escapeAttribute(id)}"></script>`
      : `<iframe src="${escapeAttribute(iframeSrc)}" title="Website FAQ" width="100%" height="340" loading="lazy" style="border:0;"></iframe>`;
  }

  if (framework === "react") {
    return mode === "floating"
      ? [
          `import { useEffect } from "react";`,
          ``,
          `export function FloatingFAQ() {`,
          `  useEffect(() => {`,
          `    const script = document.createElement("script");`,
          `    script.async = true;`,
          `    script.src = ${JSON.stringify(loaderUrl)};`,
          `    script.dataset.projectId = ${JSON.stringify(id)};`,
          `    document.body.append(script);`,
          `    return () => {`,
          `      script.intellifaqUnmount?.();`,
          `      script.remove();`,
          `    };`,
          `  }, []);`,
          `  return null;`,
          `}`,
        ].join("\n")
      : [
          `export function InlineFAQ() {`,
          `  return (`,
          `    <iframe`,
          `      src={${JSON.stringify(iframeSrc)}}`,
          `      title="Website FAQ"`,
          `      width="100%"`,
          `      height="340"`,
          `      loading="lazy"`,
          `      style={{ border: 0 }}`,
          `    />`,
          `  );`,
          `}`,
        ].join("\n");
  }

  // Next.js App Router: Client Component prevents SSR hydration mismatches and unmounts cleanly on navigation.
  return mode === "floating"
    ? [
        `"use client";`,
        ``,
        `import { useEffect } from "react";`,
        ``,
        `export function FloatingFAQ() {`,
        `  useEffect(() => {`,
        `    const script = document.createElement("script");`,
        `    script.async = true;`,
        `    script.src = ${JSON.stringify(loaderUrl)};`,
        `    script.dataset.projectId = ${JSON.stringify(id)};`,
        `    document.body.append(script);`,
        `    return () => {`,
        `      script.intellifaqUnmount?.();`,
        `      script.remove();`,
        `    };`,
        `  }, []);`,
        `  return null;`,
        `}`,
      ].join("\n")
    : [
        `"use client";`,
        ``,
        `export function InlineFAQ() {`,
        `  return (`,
        `    <iframe`,
        `      src={${JSON.stringify(iframeSrc)}}`,
        `      title="Website FAQ"`,
        `      width="100%"`,
        `      height="340"`,
        `      loading="lazy"`,
        `      style={{ border: 0 }}`,
        `    />`,
        `  );`,
        `}`,
      ].join("\n");
}
