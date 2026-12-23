// Deterministic fixture browser test for secure project deletion UI (confirmation, cancel, error, success, last-project onboarding).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.FOUNDATIONS_AFTER_URL;

test("Delete project dialog enforces typed confirmation, cancel, error handling, and clean state updates", async t => {
  assert.ok(origin, "Set FOUNDATIONS_AFTER_URL to the built frontend URL");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(8000);

  let projects = [{ _id: "site-a", name: "Library" }, { _id: "site-b", name: "Observatory" }];
  let failDelete = true;
  let deleteCalls = 0;
  let pendingGate = null;
  let resolveGate = null;

  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/admin/login") {
      return route.fulfill({ json: { access_token: "fixture-token", expires_at: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.pathname === "/admin/projects" && route.request().method() === "GET") {
      return route.fulfill({ json: projects });
    }
    if (url.pathname.startsWith("/admin/projects/") && route.request().method() === "DELETE") {
      deleteCalls += 1;
      const id = decodeURIComponent(url.pathname.split("/").pop());
      if (pendingGate) await pendingGate;
      if (failDelete) return route.fulfill({ status: 503, json: { detail: "Database temporarily unavailable." } });
      projects = projects.filter(item => item._id !== id);
      return route.fulfill({ json: { message: "Project deleted", project_id: id, deleted_faqs: 1, deleted_unanswered_questions: 1 } });
    }
    if (url.pathname === "/admin/faqs") return route.fulfill({ json: [] });
    if (url.pathname === "/admin/unanswered-questions") return route.fulfill({ json: [] });
    if (url.pathname.endsWith("/widget-settings")) {
      return route.fulfill({ json: { title: "Help", accent: "#1a4d52", welcome: "Hi", suggestions: [] } });
    }
    return route.continue();
  });

  await page.goto(origin + "/admin/");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();

  const nav = page.getByRole("navigation", { name: "Project sections" });
  await nav.getByRole("button", { name: "Settings", exact: true }).click();

  const danger = page.locator(".danger-zone");
  const trigger = danger.getByRole("button", { name: "Delete project" });
  await trigger.click();

  // Dialog opens with disabled confirm until exact project name matches.
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("heading", { name: /Delete “Library”\?/ }).waitFor();
  const confirmInput = dialog.getByLabel(/Type Library to confirm/);
  const confirmBtn = dialog.getByRole("button", { name: "Delete project" });
  assert.ok(await confirmBtn.isDisabled());
  await confirmInput.fill("library");
  assert.ok(await confirmBtn.isDisabled());

  // Cancel closes dialog without calling DELETE and restores focus.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await dialog.count(), 0);
  assert.equal(deleteCalls, 0);
  assert.ok(await trigger.evaluate(el => el === document.activeElement));

  // Reopen, Escape cancels cleanly.
  await trigger.click();
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await dialog.count(), 0);
  assert.equal(deleteCalls, 0);

  // Exact name enables Delete; failure displays error and keeps dialog open.
  await trigger.click();
  await confirmInput.fill("Library");
  const submitBtn = dialog.getByRole("button", { name: /Delete project|Deleting/ });
  assert.ok(await submitBtn.isEnabled());
  await submitBtn.click();
  await dialog.getByRole("alert").getByText(/Could not delete this project/).waitFor();
  assert.equal(deleteCalls, 1);

  // Successful delete prevents double submit while processing, switches to remaining project, shows notice.
  failDelete = false;
  pendingGate = new Promise(resolve => { resolveGate = resolve; });
  await submitBtn.click();
  await dialog.getByText("Deleting project…").waitFor();
  assert.ok(await submitBtn.isDisabled());
  resolveGate();
  pendingGate = null;

  await page.getByRole("status").getByText(/Deleted project “Library”/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Website project" }).getAttribute("data-project-id"), "site-b");
  assert.equal(deleteCalls, 2);

  // Deleting the final project returns to empty first-project onboarding with confirmation notice.
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".danger-zone").getByRole("button", { name: "Delete project" }).click();
  await page.getByRole("alertdialog").getByLabel(/Type Observatory to confirm/).fill("Observatory");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete project" }).click();
  await page.getByRole("heading", { name: "Create your first website project" }).waitFor();
  await page.getByRole("status").getByText(/Deleted project “Observatory”/).waitFor();
});
