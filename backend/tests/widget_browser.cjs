// Run with playwright-core and Google Chrome (also exercised in repository CI).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

const { mkdir } = require("node:fs/promises");

async function capture(page, name) {
  if (!process.env.WIDGET_SCREENSHOTS) return;
  await mkdir(process.env.WIDGET_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, name + ".png") });
}

const service = "https://faq.example/widget/";
const assets = path.join(__dirname, "../static/widget");
const fallback = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";

for (const [project, width] of [["saaram", 1280], ["researchcompass", 320]]) {
  test(`floating FAQ on ${project} at ${width}px`, async (t) => {
    const title = project === "saaram" ? "Saaram" : "ResearchCompass";
    const answer = project === "saaram" ? "Saaram summarizes Telugu news articles." : "ResearchCompass helps you explore research papers.";
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: width === 320 ? 640 : 740 } });
    page.setDefaultTimeout(5000);
    const requests = [];
    let releaseAnswer;
    const firstAnswer = new Promise((resolve) => { releaseAnswer = resolve; });
    // Separate host and service origins. Serve the real widget files and stub /ask.
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname === `${project}.example`) {
        const loader = `<script src="${service}loader.js" data-project-id="${project}" data-title="${title}"></script>`;
        const embed = url.pathname === "/inline"
          ? `<iframe title="Inline FAQ" src="${service}?project_id=${project}" style="display:block;width:100%;height:320px;border:0"></iframe>`
          : loader + loader;
        return route.fulfill({ contentType: "text/html", body: `
          <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
          <style>*{box-sizing:border-box} body{margin:0;background:#f6f6f8;color:#292936;font:16px system-ui} main{max-width:640px;padding:24px} h1{font-size:22px} button,iframe{display:none}</style>
          <script src="${service}loader.js"></script><body><main><h1>${title}</h1>${embed}</main></body>` });
      }
      if (url.origin !== "https://faq.example") return route.abort();
      if (url.pathname.endsWith("/widget-settings")) return route.fulfill({ status: 404, body: "" });
      if (url.pathname === "/ask") {
        requests.push(request.postDataJSON());
        if (requests.length === 1) await firstAnswer;
        if (requests.at(-1).question === "Retry this" && requests.filter((r) => r.question === "Retry this").length === 1)
          return route.abort();
        if (requests.at(-1).question === "Unknown topic")
          return route.fulfill({ json: { answer: fallback, confidence: 0.1 } });
        if (requests.at(-1).question === "Too many requests" && requests.filter(r => r.question === "Too many requests").length === 1)
          return route.fulfill({ status: 429, headers: { "Retry-After": "2" }, json: { detail: "private detail" } });
        if (requests.at(-1).question === "Throttle without header")
          return route.fulfill({ status: 429, body: "" });
        if (requests.at(-1).question === "Server error")
          return route.fulfill({ status: 503, json: { answer: "private detail" } });
        if (requests.at(-1).question === "Invalid data")
          return route.fulfill({ json: { confidence: 0.9 } });
        if (requests.at(-1).question === "Invalid response")
          return route.fulfill({ contentType: "text/html", body: "<html>bad</html>" });
        return route.fulfill({ json: { answer } });
      }
      const file = url.pathname === "/widget/" ? "index.html" : path.basename(url.pathname);
      return route.fulfill({ path: path.join(assets, file) });
    });

    await page.goto(`https://${project}.example/`);
    const open = page.getByRole("button", { name: "Open website FAQ" });
    await open.waitFor();
    assert.equal(await page.locator("#intellifaq-launcher").count(), 1);
    assert.equal(await page.locator("iframe").count(), 0);
    await open.press("Enter");
    const panel = page.getByRole("dialog");
    assert.equal(await panel.getAttribute("aria-labelledby"), "title");
    assert.equal(await panel.locator("header .assistant").count(), 0);
    await panel.getByText(title, { exact: true }).waitFor();
    const box = await panel.boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= page.viewportSize().height);
    const frame = page.frameLocator("iframe");
    const question = frame.getByLabel("Your question");
    assert.ok(await frame.getByRole("button", { name: "Send question" }).isDisabled());
    await question.fill("What does this do?");
    await question.press("Enter");
    await frame.getByRole("status").filter({ hasText: "Searching" }).waitFor();
    releaseAnswer();
    await frame.getByText(answer).waitFor();
    assert.deepEqual(requests, [{ project_id: project, question: "What does this do?" }]);
    await capture(page, width === 320 ? "floating-mobile" : "floating-desktop");
    await question.press("Escape");
    await open.waitFor();
    assert.ok(await open.evaluate((el) => el.matches(":focus")));
    await open.click();
    await frame.getByText(answer).waitFor();
    await page.getByRole("button", { name: "Minimize FAQ" }).click();
    await open.click();
    await frame.getByText("What does this do?").waitFor();
    assert.equal(await question.inputValue(), "");
    await question.fill("Unknown topic");
    await question.press("Enter");
    await frame.getByText(fallback).waitFor();
    assert.equal(await question.inputValue(), "Unknown topic");
    await question.fill("Retry this");
    await question.press("Enter");
    await frame.getByRole("status").filter({ hasText: "Try sending" }).waitFor();
    assert.equal(await question.inputValue(), "Retry this");
    await question.press("Enter");
    await frame.getByText(answer).nth(1).waitFor();
    assert.equal(await frame.locator(".bubble.user").count(), 3);
    await question.fill("Too many requests");
    await question.press("Enter");
    const feedback = frame.getByRole("status");
    const send = frame.getByRole("button", { name: "Send question" });
    await feedback.filter({ hasText: /Too many requests. Wait at least/ }).waitFor();
    assert.equal(await question.inputValue(), "Too many requests");
    assert.ok(await send.isDisabled());
    const count = requests.length;
    await question.press("Enter");
    await question.evaluate(el => el.form.requestSubmit());
    assert.equal(requests.length, count);
    await feedback.filter({ hasText: /You can try again now/ }).waitFor();
    assert.equal(requests.length, count, "No automatic retry");
    assert.ok(await send.isEnabled());
    await question.press("Enter");
    await frame.getByText(answer).nth(2).waitFor();
    assert.equal(requests.length, count + 1);
    assert.equal(await frame.locator(".bubble.user").count(), 4, "Retry must not duplicate the question bubble");
    for (const [text, expected] of [
      ["Throttle without header", /Too many requests. Please wait/],
      ["Server error", /unexpected error/],
      ["Invalid data", /unreadable response/],
      ["Invalid response", /unreadable response/],
    ]) {
      await question.fill(text);
      await question.press("Enter");
      await feedback.filter({ hasText: expected }).waitFor();
      assert.equal(await question.inputValue(), text);
      assert.ok(await send.isEnabled());
      assert.equal(await frame.getByText("private detail").count(), 0);
    }
    assert.ok(requests.every((r) => Object.keys(r).sort().join(",") === "project_id,question"));
    await page.getByRole("button", { name: "Close and clear FAQ" }).click();
    assert.equal(await page.locator("iframe").count(), 0);
    await open.click();
    assert.equal(await question.inputValue(), "");
    assert.equal(await frame.locator(".bubble.user").count(), 0);

    await page.goto(`https://${project}.example/inline`);
    const inline = page.frameLocator('iframe[title="Inline FAQ"]');
    await inline.getByRole("heading", { name: "Search the FAQs" }).waitFor();
    assert.equal(await inline.getByText("Inline FAQ", { exact: true }).count(), 0);
    await inline.getByLabel("Your question").fill("What does this do?");
    await inline.getByLabel("Your question").press("Enter");
    await inline.getByRole("status").filter({ hasText: answer }).waitFor();
    await inline.getByRole("status").evaluate((status) => new Promise((resolve) => {
      const view = status.ownerDocument.defaultView;
      view.requestAnimationFrame(() => view.requestAnimationFrame(resolve));
    }));
    await capture(page, width === 320 ? "inline-mobile" : "inline-desktop");
    const inlineQuestion = inline.getByLabel("Your question");
    for (const [text, expected] of [
      ["Unknown topic", fallback],
      ["Throttle without header", /Too many requests. Please wait/],
      ["Server error", /unexpected error/],
      ["Invalid data", /unreadable response/],
    ]) {
      await inlineQuestion.fill(text);
      await inlineQuestion.press("Enter");
      await inline.getByRole("status").filter({ hasText: expected }).waitFor();
      assert.equal(await inlineQuestion.inputValue(), text);
    }
    assert.ok(requests.every(r => r.project_id === project && Object.keys(r).sort().join(",") === "project_id,question"));
  });
}
