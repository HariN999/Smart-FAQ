// Deterministic fixture browser test for Test Your FAQs (loading, matched, fallback, error, project switch).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.FOUNDATIONS_AFTER_URL;
const fallback = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";

test("Test Your FAQs handles loading, match, fallback, error, and project switching", async t => {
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
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("button", { name: "FAQs", exact: true }).click();

  const tester = page.getByRole("region", { name: "Test your FAQs" });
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
  await tester.getByText("91% confidence (score 0.912)").waitFor();
  await tester.getByText("Matched FAQ: Opening hours?").waitFor();
  await tester.getByText("9 AM to 5 PM.", { exact: true }).waitFor();
  assert.equal(calls[0].path, "/admin/projects/site-a/test-search");

  // Switching projects clears input and previous results.
  await page.getByRole("button", { name: "Website project" }).click();
  await page.getByRole("option", { name: /Observatory/ }).click();
  assert.equal(await input.inputValue(), "");
  assert.equal(await tester.locator(".faq-tester-result").count(), 0);

  // Fallback state
  mode = "fallback";
  await input.fill("Unrelated question");
  await button.click();
  await tester.getByText("Fallback — no confident match").waitFor();
  await tester.getByText("18% confidence — below 40% threshold (score 0.180)").waitFor();
  await tester.getByText(fallback).waitFor();
  await tester.getByText(/not recorded in Unanswered questions/i).waitFor();
  assert.equal(calls[1].path, "/admin/projects/site-b/test-search");

  // Error state
  mode = "error";
  await input.fill("Trigger error");
  await button.click();
  await tester.getByRole("alert").getByText("Could not test your FAQs. Check your connection and try again.").waitFor();
  assert.equal(await tester.locator(".faq-tester-result").count(), 0);
  assert.ok(await button.isEnabled());

  // Mobile overflow check at 320px
  await page.setViewportSize({ width: 320, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
});
