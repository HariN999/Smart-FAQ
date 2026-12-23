// Dynamic cross-origin integration acceptance test (PR 4):
// Proves two independent host origins (site-alpha.example, site-beta.example) and a separate
// IntelliFAQ origin (faq.example) reflect live FAQ content AND widget appearance updates
// on reload while the original embed snippets and host website HTML stay byte-for-byte unchanged.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

const service = "https://faq.example/widget/";
const assets = path.join(__dirname, "../static/widget");
const fallback = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";

test("two independent host origins reflect live FAQ and appearance updates without snippet changes", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);

  // Simulated IntelliFAQ backend state mutated dynamically between reloads.
  const state = {
    alpha: {
      settings: { title: "Alpha Docs", accent: "#1a4d52", foreground: "#ffffff", welcome: "Ask Alpha!", suggestions: ["What is Alpha?"] },
      faqs: { "What is Alpha?": "Alpha v1 answer." },
    },
    beta: {
      settings: { title: "Beta Help", accent: "#1d4ed8", foreground: "#ffffff", welcome: "Ask Beta!", suggestions: ["What is Beta?"] },
      faqs: { "What is Beta?": "Beta v1 answer." },
    },
  };

  // Fixed, byte-for-byte unchanging host HTML snippets (no editable appearance attributes!).
  const hostHtml = {
    "site-alpha.example": {
      "/floating": `<!doctype html><title>Alpha</title><style>body{background:#fff;color:#111}button{background:red!important;padding:99px!important}</style><main><h1>Alpha Host</h1><script async src="${service}loader.js?v=2" data-project-id="alpha"></script><script async src="${service}loader.js?v=2" data-project-id="alpha"></script></main>`,
      "/inline": `<!doctype html><title>Alpha Inline</title><main><h1>Alpha Inline</h1><iframe title="Inline FAQ" src="${service}?project_id=alpha" width="100%" height="340" loading="lazy" style="border:0;"></iframe></main>`,
    },
    "site-beta.example": {
      "/floating": `<!doctype html><title>Beta</title><main><h1>Beta Host</h1><script async src="${service}loader.js?v=2" data-project-id="beta"></script></main>`,
      "/inline": `<!doctype html><title>Beta Inline</title><main><h1>Beta Inline</h1><iframe title="Inline FAQ" src="${service}?project_id=beta" width="100%" height="340" loading="lazy" style="border:0;"></iframe></main>`,
    },
  };
  const originalSnapshot = JSON.stringify(hostHtml);
  const askLog = [];

  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (hostHtml[url.hostname]?.[url.pathname]) {
      return route.fulfill({ contentType: "text/html", body: hostHtml[url.hostname][url.pathname] });
    }
    if (url.origin !== "https://faq.example") return route.abort();
    const match = url.pathname.match(/^\/projects\/([^/]+)\/widget-settings$/);
    if (match) {
      const proj = state[match[1]];
      if (!proj) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
        json: proj.settings,
      });
    }
    if (url.pathname === "/ask") {
      const payload = req.postDataJSON();
      askLog.push(payload);
      const proj = state[payload.project_id];
      const answer = proj?.faqs[payload.question] ?? fallback;
      return route.fulfill({ json: { answer, confidence: answer === fallback ? 0.1 : 0.94 } });
    }
    const file = url.pathname === "/widget/" ? "index.html" : path.basename(url.pathname);
    return route.fulfill({ path: path.join(assets, file) });
  });

  // 1. Alpha floating v1 (also confirms duplicate loader script mounts only ONE launcher)
  await page.goto("https://site-alpha.example/floating");
  assert.equal(await page.locator("#intellifaq-launcher").count(), 1);
  await page.getByRole("button", { name: "Open website FAQ" }).click();
  await page.getByRole("dialog").getByText("Alpha Docs", { exact: true }).waitFor();
  const alphaFrame = page.frameLocator("iframe");
  await alphaFrame.getByRole("button", { name: "What is Alpha?" }).click();
  await alphaFrame.getByText("Alpha v1 answer.").waitFor();
  assert.equal(await alphaFrame.locator("html").evaluate((el) => el.style.getPropertyValue("--faq-accent")), "#1a4d52");

  // 2. Beta floating v1 — strict isolation from Alpha
  await page.goto("https://site-beta.example/floating");
  await page.getByRole("button", { name: "Open website FAQ" }).click();
  await page.getByRole("dialog").getByText("Beta Help", { exact: true }).waitFor();
  const betaFrame = page.frameLocator("iframe");
  await betaFrame.getByLabel("Your question").fill("What is Alpha?");
  await betaFrame.getByLabel("Your question").press("Enter");
  await betaFrame.getByText(fallback).waitFor();
  await betaFrame.getByRole("button", { name: "What is Beta?" }).click();
  await betaFrame.getByText("Beta v1 answer.").waitFor();

  // 3. Mutate Alpha server-side ONLY (FAQ edited, new FAQ published, appearance changed)
  state.alpha.settings = {
    title: "Alpha Support v2",
    accent: "#9a3412",
    foreground: "#ffffff",
    welcome: "Updated Alpha greeting!",
    suggestions: ["Where are releases?"],
  };
  state.alpha.faqs["What is Alpha?"] = "Alpha v2 updated answer.";
  state.alpha.faqs["Where are releases?"] = "On GitHub Releases.";
  delete state.beta.faqs["What is Beta?"]; // Simulate unpublishing Beta FAQ

  // Verify host website HTML and snippets remain byte-for-byte unchanged!
  assert.equal(JSON.stringify(hostHtml), originalSnapshot);

  // 4. Reload Alpha floating & inline — updated title, accent, welcome, suggestions, FAQ immediately live!
  await page.goto("https://site-alpha.example/floating");
  await page.getByRole("button", { name: "Open website FAQ" }).click();
  await page.getByRole("dialog").getByText("Alpha Support v2", { exact: true }).waitFor();
  await alphaFrame.getByText("Updated Alpha greeting!").waitFor();
  assert.equal(await alphaFrame.locator("html").evaluate((el) => el.style.getPropertyValue("--faq-accent")), "#9a3412");
  await alphaFrame.getByRole("button", { name: "Where are releases?" }).click();
  await alphaFrame.getByText("On GitHub Releases.").waitFor();

  await page.goto("https://site-alpha.example/inline");
  const alphaInline = page.frameLocator('iframe[title="Inline FAQ"]');
  await alphaInline.getByRole("heading", { name: "Alpha Support v2" }).waitFor();
  await alphaInline.getByLabel("Your question").fill("What is Alpha?");
  await alphaInline.getByLabel("Your question").press("Enter");
  await alphaInline.getByRole("status").filter({ hasText: "Alpha v2 updated answer." }).waitFor();

  // 5. Reload Beta inline — unpublished FAQ now returns safe fallback; Alpha stays isolated!
  await page.goto("https://site-beta.example/inline");
  const betaInline = page.frameLocator('iframe[title="Inline FAQ"]');
  await betaInline.getByRole("heading", { name: "Beta Help" }).waitFor();
  await betaInline.getByLabel("Your question").fill("What is Beta?");
  await betaInline.getByLabel("Your question").press("Enter");
  await betaInline.getByRole("status").filter({ hasText: fallback }).waitFor();
  assert.ok(askLog.every((entry) => entry.project_id === "alpha" || entry.project_id === "beta"));
});
