// Deterministic fixture browser tests for restricted-storage auth and Unicode input limits.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.FOUNDATIONS_AFTER_URL;
const WARNING = "Browser storage is unavailable. Your session will end if you refresh or close this page.";

async function mockAdminApi(page, state) {
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    const method = req.method();
    if (url.pathname === "/admin/login" && method === "POST") {
      state.loginCount += 1;
      const token = `fixture-token-${state.loginCount}`;
      return route.fulfill({ json: { access_token: token, expires_at: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.pathname === "/admin/projects" && method === "GET") {
      return route.fulfill({ json: state.projects });
    }
    if (url.pathname === "/admin/projects" && method === "POST") {
      const body = req.postDataJSON();
      state.createdProjects.push(body.name);
      const created = { _id: `site-${state.createdProjects.length}`, name: body.name };
      state.projects = [...state.projects, created];
      return route.fulfill({ status: 201, json: created });
    }
    if (url.pathname === "/admin/faqs" && method === "GET") {
      return route.fulfill({ json: state.faqs });
    }
    if (url.pathname === "/admin/faqs" && method === "POST") {
      const body = req.postDataJSON();
      state.createdFaqs.push(body);
      state.faqs = [...state.faqs, { _id: `faq-${state.createdFaqs.length}`, ...body, published: false }];
      return route.fulfill({ json: { message: "FAQ added" } });
    }
    const pubMatch = url.pathname.match(/^\/admin\/faqs\/([^/]+)\/publication$/);
    if (pubMatch && method === "PATCH") {
      const id = decodeURIComponent(pubMatch[1]);
      const body = req.postDataJSON();
      state.faqs = state.faqs.map(item => item._id === id ? { ...item, published: body.published } : item);
      return route.fulfill({ json: { message: "FAQ publication updated", published: body.published } });
    }
    const faqMatch = url.pathname.match(/^\/admin\/faqs\/([^/]+)$/);
    if (faqMatch && method === "PUT") {
      const id = decodeURIComponent(faqMatch[1]);
      const body = req.postDataJSON();
      state.updatedFaqs.push({ id, ...body });
      state.faqs = state.faqs.map(item => item._id === id ? { ...item, ...body } : item);
      return route.fulfill({ json: { message: "FAQ updated" } });
    }
    if (faqMatch && method === "DELETE") {
      const id = decodeURIComponent(faqMatch[1]);
      state.deletedFaqs.push(id);
      state.faqs = state.faqs.filter(item => item._id !== id);
      return route.fulfill({ json: { message: "FAQ deleted" } });
    }
    if (url.pathname === "/admin/unanswered-questions" && method === "GET") {
      return route.fulfill({ json: state.inbox });
    }
    if (url.pathname.endsWith("/widget-settings") && method === "GET") {
      return route.fulfill({ json: { title: "Help", accent: "#1a4d52", welcome: "Hi", suggestions: [] } });
    }
    return route.continue();
  });
}

async function login(page) {
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("restricted-storage auth warns in onboarding and workspace, clears stale sessions, and resets on logout/refresh", async t => {
  assert.ok(origin, "Set FOUNDATIONS_AFTER_URL to the built frontend URL");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());

  // 1. Normal login shows no warning and persists across reload.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await mockAdminApi(page, {
      loginCount: 0,
      projects: [{ _id: "site-a", name: "Library" }],
      createdProjects: [], faqs: [], createdFaqs: [], updatedFaqs: [], deletedFaqs: [], inbox: [],
    });
    await page.goto(origin + "/admin/");
    await login(page);
    await page.getByRole("button", { name: "Logout" }).waitFor();
    assert.equal(await page.locator(".session-warning").count(), 0);
    await page.reload();
    await page.getByRole("button", { name: "Logout" }).waitFor();
    assert.equal(await page.locator(".session-warning").count(), 0);
    await ctx.close();
  }

  // 2. Restricted storage during onboarding shows accessible warning, survives in memory, ends on refresh, clears on logout.
  for (const projects of [[], [{ _id: "site-a", name: "Library" }]]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      const proto = Storage.prototype;
      const origSet = proto.setItem;
      proto.setItem = function setItem(key, value) {
        if (this === window.sessionStorage && key === "intellifaq.adminSession") {
          throw new DOMException("Storage disabled", "SecurityError");
        }
        return origSet.call(this, key, value);
      };
    });
    await mockAdminApi(page, {
      loginCount: 0, projects,
      createdProjects: [], faqs: [], createdFaqs: [], updatedFaqs: [], deletedFaqs: [], inbox: [],
    });
    await page.goto(origin + "/admin/");
    await login(page);
    const warning = page.locator(".session-warning");
    await warning.waitFor();
    assert.equal(await warning.getAttribute("role"), "status");
    assert.equal((await warning.textContent()).trim(), WARNING);
    if (projects.length === 0) {
      await page.getByRole("heading", { name: "Create your first website project" }).waitFor();
    } else {
      await page.getByRole("heading", { name: "Overview" }).waitFor();
    }

    // Logout clears warning and returns to login.
    await page.getByRole("button", { name: "Logout" }).click();
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    assert.equal(await warning.count(), 0);

    // Logging in again re-shows warning; refresh terminates temporary session.
    await login(page);
    await warning.waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    assert.equal(await warning.count(), 0);
    await ctx.close();
  }

  // 3. Previously stored stale session is removed when a new persistence attempt fails (write throws, remove succeeds).
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await mockAdminApi(page, {
      loginCount: 0,
      projects: [{ _id: "site-a", name: "Library" }],
      createdProjects: [], faqs: [], createdFaqs: [], updatedFaqs: [], deletedFaqs: [], inbox: [],
    });
    await page.goto(origin + "/admin/");
    await page.evaluate(() => {
      const proto = Storage.prototype;
      const origSet = proto.setItem;
      const future = Math.floor(Date.now() / 1000) + 3600;
      window.sessionStorage.setItem("intellifaq.adminSession", JSON.stringify({ token: "stale-token", expiresAt: future }));
      // Trigger login screen with an already-stored stale session present via storage patch after mount.
      proto.setItem = function setItem(key, value) {
        if (this === window.sessionStorage && key === "intellifaq.adminSession") {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        return origSet.call(this, key, value);
      };
    });
    await login(page);
    await page.locator(".session-warning").waitFor();
    assert.equal(await page.evaluate(() => window.sessionStorage.getItem("intellifaq.adminSession")), null);
    await page.reload();
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    await ctx.close();
  }
});

test("Unicode code-point validation blocks oversized input without truncation and preserves legacy FAQ actions", async t => {
  assert.ok(origin, "Set FOUNDATIONS_AFTER_URL to the built frontend URL");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);

  const state = {
    loginCount: 0,
    projects: [],
    createdProjects: [],
    faqs: [{
      _id: "oversized",
      question: "ప్రశ్న" + "😀".repeat(1000),
      answer: "సమాధానం " + "a".repeat(4000),
      published: false,
    }],
    createdFaqs: [],
    updatedFaqs: [],
    deletedFaqs: [],
    inbox: [],
  };
  await mockAdminApi(page, state);
  await page.goto(origin + "/admin/");
  await login(page);

  // Onboarding project name: 101 emoji inserted intact without silent truncation and blocked with accessible error.
  const nameInput = page.getByLabel("New project name");
  const createBtn = page.getByRole("button", { name: "Create project" });
  const emoji101 = "😀".repeat(101);
  await nameInput.click();
  await page.keyboard.insertText(emoji101);
  assert.equal(await nameInput.inputValue(), emoji101);
  assert.equal(await nameInput.getAttribute("aria-invalid"), "true");
  assert.equal(await nameInput.getAttribute("aria-describedby"), "project-name-limit-error");
  const projErr = page.locator("#project-name-limit-error");
  assert.equal(await projErr.getAttribute("role"), "alert");
  assert.match(await projErr.textContent(), /100 characters or fewer \(currently 101\)/);
  assert.ok(await createBtn.isDisabled());

  // 100 supplementary-plane characters accepted intact (200 UTF-16 code units).
  const emoji100 = "😀".repeat(100);
  await nameInput.fill(emoji100);
  assert.equal(await nameInput.inputValue(), emoji100);
  assert.equal(await projErr.count(), 0);
  assert.ok(await createBtn.isEnabled());
  await createBtn.click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  assert.equal(state.createdProjects[0], emoji100);

  // FAQ section: Telugu + mixed emoji boundaries on create form.
  const nav = page.getByRole("navigation", { name: "Project sections" });
  await nav.getByRole("button", { name: "FAQs", exact: true }).click();
  const newQ = page.locator("#new-faq-question");
  const newA = page.locator("#new-faq-answer");
  const addBtn = page.getByRole("button", { name: "Add FAQ as draft" });

  const mixedPrefix = "ప్రశ్న 😀 FAQ ";
  const ansPrefix = "సమాధానం ";
  const q1001 = mixedPrefix + "q".repeat(1001 - Array.from(mixedPrefix).length);
  const a4001 = ansPrefix + "😀".repeat(4001 - Array.from(ansPrefix).length);
  await newQ.fill(q1001);
  await newA.fill(a4001);
  assert.equal(await newQ.inputValue(), q1001);
  assert.equal(await newA.inputValue(), a4001);
  assert.equal(await newQ.getAttribute("aria-describedby"), "new-faq-question-limit");
  assert.equal(await newA.getAttribute("aria-describedby"), "new-faq-answer-limit");
  assert.match(await page.locator("#new-faq-question-limit").textContent(), /1000 characters or fewer \(currently 1001\)/);
  assert.match(await page.locator("#new-faq-answer-limit").textContent(), /4000 characters or fewer \(currently 4001\)/);
  assert.ok(await addBtn.isDisabled());

  const q1000 = mixedPrefix + "q".repeat(1000 - Array.from(mixedPrefix).length);
  const a4000 = ansPrefix + "😀".repeat(4000 - Array.from(ansPrefix).length);
  await newQ.fill(q1000);
  await newA.fill(a4000);
  assert.ok(await addBtn.isEnabled());
  await addBtn.click();
  await page.getByRole("status").filter({ hasText: "Draft saved." }).waitFor();
  assert.equal(state.createdFaqs[0].question, q1000);
  assert.equal(state.createdFaqs[0].answer, a4000);

  // Existing oversized FAQ remains readable, editable without truncation, Save blocked while oversized.
  const row = page.locator('[data-faq-id="oversized"]');
  await row.waitFor();
  assert.equal(await row.locator(".faq-question").textContent(), state.faqs[0].question);
  await row.locator('[data-action="edit"]').click();
  const editQ = row.locator("[data-edit-question]");
  const editA = row.locator("#edit-answer-oversized");
  assert.equal(await editQ.inputValue(), state.faqs[0].question);
  assert.equal(await editA.inputValue(), state.faqs[0].answer);
  assert.match(await row.locator("#edit-question-limit-oversized").textContent(), /1000 characters or fewer/);
  assert.match(await row.locator("#edit-answer-limit-oversized").textContent(), /4000 characters or fewer/);
  assert.ok(await row.getByRole("button", { name: "Save" }).isDisabled());
  await row.getByRole("button", { name: "Cancel" }).click();

  // Publication and deletion remain available on the oversized FAQ.
  const pubBtn = row.locator('[data-action="publication"]');
  assert.ok(await pubBtn.isEnabled());
  await pubBtn.click();
  await page.getByRole("status").filter({ hasText: "FAQ published." }).waitFor();
  assert.equal(await pubBtn.textContent(), "Unpublish");

  page.once("dialog", dialog => dialog.accept());
  await row.getByRole("button", { name: /^Delete FAQ:/ }).click();
  await page.getByRole("status").filter({ hasText: "FAQ deleted." }).waitFor();
  assert.deepEqual(state.deletedFaqs, ["oversized"]);
  await ctx.close();
});
