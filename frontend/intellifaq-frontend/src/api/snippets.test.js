import test from "node:test";
import assert from "node:assert/strict";
import { buildEmbedSnippet, buildStandaloneUrl, contrastForeground, escapeAttribute, isLocalOrigin } from "./snippets.js";

test("escapeAttribute escapes all five HTML attribute characters", () => {
  assert.equal(escapeAttribute(`a&b"c'd<e>f`), "a&amp;b&quot;c&#39;d&lt;e&gt;f");
});

test("floating HTML snippet stays stable and omits editable appearance settings", () => {
  const snippet = buildEmbedSnippet({
    widgetOrigin: "https://faq.example.org/",
    projectId: "proj-1",
    mode: "floating",
    framework: "html",
  });
  assert.equal(
    snippet,
    `<script async src="https://faq.example.org/widget/loader.js?v=2" data-project-id="proj-1"></script>`,
  );
  assert.ok(!snippet.includes("data-title"));
  assert.ok(!snippet.includes("accent"));
});

test("inline HTML snippet encodes projectId and escapes special characters safely", () => {
  const snippet = buildEmbedSnippet({
    widgetOrigin: "https://faq.example.org",
    projectId: `a"b<c>&d`,
    mode: "inline",
    framework: "html",
  });
  assert.ok(snippet.includes("/widget/?project_id=a%22b%3Cc%3E%26d"));
  assert.ok(snippet.includes('title="Website FAQ"'));
  assert.ok(snippet.includes('loading="lazy"'));
});

test("React and Next.js floating snippets unmount cleanly via intellifaqUnmount", () => {
  const reactSnippet = buildEmbedSnippet({
    widgetOrigin: "https://faq.example.org",
    projectId: `proj"quoted`,
    mode: "floating",
    framework: "react",
  });
  assert.ok(!reactSnippet.startsWith(`"use client";`));
  assert.ok(reactSnippet.includes(`script.dataset.projectId = "proj\\"quoted";`));
  assert.ok(reactSnippet.includes("script.intellifaqUnmount?.();"));

  const nextSnippet = buildEmbedSnippet({
    widgetOrigin: "https://faq.example.org",
    projectId: "proj-1",
    mode: "floating",
    framework: "nextjs",
  });
  assert.ok(nextSnippet.startsWith(`"use client";`));
  assert.ok(nextSnippet.includes("script.intellifaqUnmount?.();"));
});

test("contrastForeground matches high-contrast text selection for dark and light accents", () => {
  assert.equal(contrastForeground("#1a4d52"), "#ffffff");
  assert.equal(contrastForeground("#111111"), "#ffffff");
  assert.equal(contrastForeground("#facc15"), "#000000");
  assert.equal(contrastForeground("invalid"), "#ffffff");
});

test("buildStandaloneUrl encodes projectId and isLocalOrigin detects loopback hosts", () => {
  assert.equal(
    buildStandaloneUrl({ widgetOrigin: "https://faq.example.org/", projectId: "site/a b" }),
    "https://faq.example.org/widget/?project_id=site%2Fa%20b",
  );
  assert.equal(isLocalOrigin("http://localhost:8080"), true);
  assert.equal(isLocalOrigin("http://127.0.0.1:8080"), true);
  assert.equal(isLocalOrigin("http://[::1]:8080"), true);
  assert.equal(isLocalOrigin("http://0.0.0.0:8080"), true);
  assert.equal(isLocalOrigin("http://app.localhost:8080"), true);
  assert.equal(isLocalOrigin("https://faq.example.org"), false);
});
