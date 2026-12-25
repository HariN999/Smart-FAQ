// Deterministic fixture browser test for Test Your FAQs dedicated page and sidebar active state.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.FOUNDATIONS_AFTER_URL;
const fallback = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";

test("Test Your FAQs runs from dedicated nav item with minimal active state and clears on project switch", async t => {
  assert.ok(origin, "Set FOUNDATIONS_AFTER_URL to the built frontend URL");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(8000);

  const calls = [];
  let releasePending;
  let mode = "pending";

  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/admin/login") {
      return route.fulfill({ json: { access_token: "fixture-token", expires_at: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.pathname === "/admin/projects") {
      return route.fulfill({ json: [{ _id: "site-a", name: "Library" }, { _id: "site-b", name: "Observatory" }] });
    }
    if (url.pathname === "/admin/faqs") {
      return route.fulfill({ json: [{ _id: "f1", question: "Opening hours?", answer: "9 AM to 5 PM.", published: true }] });
    }
    if (url.pathname === "/admin/unanswered-questions") return route.fulfill({ json: [] });
    if (url.pathname.endsWith("/widget-settings")) {
      return route.fulfill({ json: { title: "Help", accent: "#1a4d52", welcome: "Hi", suggestions: [] } });
    }
    if (url.pathname.endsWith("/test-search")) {
      const body = route.request().postDataJSON();
      calls.push({ path: url.pathname, body });
      if (mode === "pending") {
        await new Promise(resolve => { releasePending = resolve; });
        return route.fulfill({ json: { answer: "9 AM to 5 PM.", confidence: 0.912, matched: true, matched_question: "Opening hours?" } });
      }
      if (mode === "fallback") {
        return route.fulfill({ json: { answer: fallback, confidence: 0.18, matched: false, matched_question: null } });
      }
      if (mode === "error") {
        return route.fulfill({ status: 503, json: { detail: "Unavailable" } });
      }
      return route.fulfill({ json: { answer: "Ok", confidence: 0.8, matched: true, matched_question: "Opening hours?" } });
    }
    return route.continue();
  });

  await page.goto(origin + "/admin/");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();

  const nav = page.getByRole("navigation", { name: "Project sections" });

  // FAQs page contains only FAQ management (no embedded Test Your FAQs tester).
  await nav.getByRole("button", { name: "FAQs", exact: true }).click();
  await page.getByRole("heading", { name: "Create a draft FAQ" }).waitFor();
  assert.equal(await page.locator(".faq-tester").count(), 0);

  // Navigate to dedicated Test Your FAQs page.
  const testNavBtn = nav.getByRole("button", { name: "Test Your FAQs", exact: true });
  await testNavBtn.click();
  await page.getByRole("heading", { level: 2, name: "Test Your FAQs" }).waitFor();

  // Verify minimal active state (no rectangular colored fill or border) and preserved keyboard focus indicator.
  await page.mouse.move(0, 0);
  const activeStyles = await testNavBtn.evaluate(el => {
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, border: style.borderTopWidth, outline: style.outlineWidth, weight: style.fontWeight };
  });
  assert.equal(activeStyles.bg, "rgba(0, 0, 0, 0)");
  assert.equal(activeStyles.border, "0px");
  assert.ok(Number(activeStyles.weight) >= 600);
  await nav.getByRole("button", { name: "FAQs", exact: true }).focus();
  await page.keyboard.press("Tab");
  assert.ok(await testNavBtn.evaluate(el => el === document.activeElement && el.matches(":focus-visible") && parseFloat(getComputedStyle(el).outlineWidth) >= 2));

  const tester = page.getByRole("region", { name: "Test Your FAQs" });
  await tester.getByText("Test queries are never added to Unanswered Questions and do not modify FAQs or embeddings.").waitFor();
  const input = tester.getByLabel("Test question");
  const button = tester.getByRole("button", { name: /Test question|Testing/ });
  assert.ok(await button.isDisabled());

  // Loading -> Matched
  await input.fill("When do you open?");
  await button.click();
  await tester.getByText("Testing published FAQs…").waitFor();
  assert.ok(await button.isDisabled());
  releasePending();
  await tester.getByText("Matched", { exact: true }).waitFor();
  await tester.getByText("91% similarity (score 0.912)").waitFor();
  await tester.getByText("Matched FAQ: Opening hours?").waitFor();
  await tester.getByText("9 AM to 5 PM.", { exact: true }).waitFor();
  assert.equal(calls[0].path, "/admin/projects/site-a/test-search");

  // Switching projects via the page's project selector clears input and previous results.
  await tester.getByRole("button", { name: "Website project" }).click();
  await tester.getByRole("option", { name: /Observatory/ }).click();
  assert.equal(await input.inputValue(), "");
  assert.equal(await tester.locator(".faq-tester-result").count(), 0);

  // Fallback state
  mode = "fallback";
  await input.fill("Unrelated question");
  await button.click();
  await tester.getByText("Fallback — no confident match").waitFor();
  await tester.getByText("18% similarity (score 0.180) — not a confident match").waitFor();
  await tester.getByText(fallback).waitFor();
  assert.equal(calls[1].path, "/admin/projects/site-b/test-search");

  // Error state
  mode = "error";
  await input.fill("Trigger error");
  await button.click();
  await tester.getByRole("alert").getByText("Could not test your FAQs. Check your connection and try again.").waitFor();
  assert.equal(await tester.locator(".faq-tester-result").count(), 0);
  assert.ok(await button.isEnabled());

  // Mobile layout check at 320px (drawer navigation + zero horizontal overflow)
  await page.setViewportSize({ width: 320, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await nav.getByRole("button", { name: "Test Your FAQs", exact: true }).waitFor();
});
