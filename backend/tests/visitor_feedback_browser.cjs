// Public /widget/ visitor request feedback & keyboard retry + root-to-admin redirect regression.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.VISITOR_TEST_URL;
const fallback = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";
const answer = "Bring your library card.\n" + "Long answer ".repeat(60) + "x".repeat(200);

for (const entry of ["/", "/index.html"]) {
  test(`root entry ${entry} redirects to /admin/ and never shows the old search homepage`, async t => {
    assert.ok(origin, "Set VISITOR_TEST_URL to the same-origin frontend build");
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10000);
    await page.route("**/admin/projects", route => route.fulfill({ json: [] }));
    await page.goto(origin + entry);
    await page.getByRole("heading", { name: "Sign in to IntelliFAQ" }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/admin/");
    assert.equal(await page.getByRole("button", { name: "Search FAQs" }).count(), 0);
    assert.equal(await page.getByRole("link", { name: "Administrator sign in" }).count(), 0);
  });
}

for (const width of [320, 1280]) {
  test(`widget visitor request feedback and keyboard retry at ${width}px`, async t => {
    assert.ok(origin, "Set VISITOR_TEST_URL to the same-origin frontend build");
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(10000);
    const calls = [];
    let release;
    const first = new Promise(resolve => { release = resolve; });
    let outcome = "pending";
    await page.route("**/projects/demo/widget-settings", route => route.fulfill({
      json: { title: "Library FAQ", accent: "#1a4d52", foreground: "#ffffff", welcome: "Ask about our library.", suggestions: [] },
    }));
    await page.route("**/ask", async route => {
      const req = route.request();
      assert.equal(req.method(), "POST");
      calls.push(req.postDataJSON());
      if (outcome === "pending") {
        await first;
        return route.fulfill({ json: { answer, confidence: 0.95 } });
      }
      if (outcome === "fallback") return route.fulfill({ json: { answer: fallback, confidence: 0.1 } });
      if (outcome === "throttle") return route.fulfill({ status: 429, headers: { "Retry-After": "3" }, json: { detail: "private detail" } });
      if (outcome === "throttle-date") return route.fulfill({
        status: 429, headers: { "Retry-After": new Date(Date.now() + 4000).toUTCString() }, body: "not JSON",
      });
      if (outcome === "throttle-no-header") return route.fulfill({ status: 429, body: "" });
      if (outcome === "network") return route.abort();
      if (outcome === "http") return route.fulfill({ status: 503, json: { answer: "private detail", confidence: 0.9 } });
      if (outcome === "invalid-question") return route.fulfill({ status: 422, json: { detail: "private detail" } });
      if (outcome === "malformed") return route.fulfill({ json: { answer: null, confidence: 0 } });
      if (outcome === "invalid-json") return route.fulfill({ contentType: "text/html", body: "<html>bad</html>" });
      return route.fulfill({ json: { answer: "Published answer", confidence: 0.8 } });
    });

    await page.goto(origin + "/widget/?project_id=demo");
    await page.getByRole("heading", { name: "Library FAQ" }).waitFor();
    const question = page.getByLabel("Your question");
    const send = page.getByRole("button", { name: "Send question" });
    const status = page.getByRole("status");
    await question.waitFor();
    assert.ok(await send.isDisabled());

    await question.fill("Where can I borrow books?");
    await question.press("Enter");
    await status.getByText("Searching…").waitFor();
    assert.ok(await send.isDisabled());
    assert.equal(await question.getAttribute("readonly"), "");
    // Synthetic submit also exercises the duplicate-request guard.
    await question.evaluate(el => el.form.requestSubmit());
    assert.equal(calls.length, 1);
    release();
    await status.getByText(answer, { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    async function submit(next, text) {
      outcome = next;
      await question.fill(text);
      await question.press("Enter");
    }
    await submit("fallback", "Unrelated question");
    await status.getByText(fallback, { exact: true }).waitFor();
    assert.equal(await question.inputValue(), "Unrelated question");

    for (const next of ["throttle", "throttle-date"]) {
      await submit(next, "Retry question");
      await status.getByText(/Too many requests. Wait at least/).waitFor();
      assert.equal(await question.inputValue(), "Retry question");
      assert.ok(await send.isDisabled());
      const count = calls.length;
      await question.press("Enter");
      await question.evaluate(el => el.form.requestSubmit());
      assert.equal(calls.length, count);
      await status.getByText(/You can try again now/).waitFor();
      assert.equal(calls.length, count, "Timer must never send a request");
      assert.ok(await send.isEnabled());
      outcome = "answer";
      await question.press("Enter");
      await status.getByText("Published answer", { exact: true }).waitFor();
      assert.equal(calls.length, count + 1);
    }
    for (const [next, expected] of [
      ["throttle-no-header", /Too many requests. Please wait/],
      ["network", /Could not reach the FAQ service/],
      ["http", /unexpected error/],
      ["invalid-question", /could not accept this question/],
      ["malformed", /unreadable response/],
      ["invalid-json", /unreadable response/],
    ]) {
      await submit(next, "Keep my question");
      await status.getByText(expected).waitFor();
      assert.equal(await question.inputValue(), "Keep my question");
      assert.ok(await send.isEnabled());
      assert.equal(await page.getByText("private detail").count(), 0);
    }
    await submit("answer", "Keep my question");
    await status.getByText("Published answer", { exact: true }).waitFor();
    assert.ok(calls.every(payload => payload.project_id === "demo" && typeof payload.question === "string"));
    assert.equal(calls.length, 13);
  });
}
