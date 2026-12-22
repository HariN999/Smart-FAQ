// Two real HTTP origins, FastAPI static assets and live /ask retrieval.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");

test("inline and floating embeds share a host page and retrieve separate published answers", async (t) => {
  const api = "http://127.0.0.1:8000";
  const host = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>IntelliFAQ Integration Test</title>
      <h1>Welcome to My Website</h1><p>This is an independent website.</p><h2>Frequently Asked Questions</h2>
      <script async src="${api}/widget/loader.js" data-project-id="saaram"></script>
      <iframe src="${api}/widget/?project_id=default" title="Website FAQ" width="100%" height="300" loading="lazy"></iframe>`);
  });
  await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
  t.after(() => host.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const screenshots = process.env.WIDGET_SCREENSHOTS;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const [device, width, height] of [["desktop", 1280, 800], ["mobile", 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`http://127.0.0.1:${host.address().port}/`);
    const blocked = await page.evaluate(async (api) => {
      try {
        await fetch(api + "/admin/login", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "invalid", password: "invalid" }),
        });
        return false;
      } catch { return true; }
    }, api);
    assert.equal(blocked, true, "untrusted origin cannot read admin responses");
    const inline = page.frameLocator('iframe[title="Website FAQ"]');
    const floating = page.frameLocator('iframe[title="Ask a question"]');
    async function ask(frame) {
      await frame.getByRole("button", { name: "What does this website do?" }).click();
    }
    async function capture(mode) {
      if (screenshots) await page.screenshot({ path: path.join(screenshots, device + "-" + mode + ".png") });
    }
    await inline.getByRole("heading", { name: "default help" }).waitFor();
    await inline.getByText("Welcome to default").waitFor();
    assert.equal(await inline.locator("form button").evaluate((button) =>
      getComputedStyle(button.ownerDocument.documentElement).getPropertyValue("--faq-accent").trim()), "#225566");
    await ask(inline);
    await inline.getByText("This website provides a searchable FAQ.").waitFor();
    await capture("inline");
    await page.getByRole("button", { name: "Open website FAQ" }).click();
    await page.getByRole("dialog", { name: "saaram help" }).waitFor();
    await floating.getByText("Welcome to saaram").waitFor();
    assert.equal(await floating.getByRole("heading", { name: "Search the FAQs" }).count(), 0);
    assert.ok(await inline.getByRole("heading", { name: "default help" }).isVisible());
    assert.ok((await page.locator('iframe[title="Ask a question"]').getAttribute("src")).includes("floating=1"));
    const appearance = await floating.locator("main").evaluate((main) => {
      const svg = main.querySelector("button svg");
      return {
        stroke: getComputedStyle(svg).stroke,
        iconWidth: svg.getBoundingClientRect().width,
        scroll: getComputedStyle(main.querySelector("#history")).overflowY,
        composerBottom: main.querySelector("form").getBoundingClientRect().bottom,
        height: main.getBoundingClientRect().height
      };
    });
    assert.notEqual(appearance.stroke, "none");
    assert.ok(appearance.iconWidth > 0);
    assert.equal(appearance.scroll, "auto");
    assert.ok(appearance.composerBottom > appearance.height * 0.8);
    assert.equal(await floating.locator("form button").evaluate((button) =>
      getComputedStyle(button.ownerDocument.documentElement).getPropertyValue("--faq-accent").trim()), "#fff1aa");
    await ask(floating);
    await floating.getByText("Saaram summarizes Telugu news articles.").waitFor();
    await capture("floating");

    await page.getByRole("button", { name: "Minimize FAQ" }).click();

    // A single intercepted 429 on the actual embedded page, followed by
    // a manual retry against the live project's public /ask.
    // This exercises browser handling, not the backend limiter (covered separately).
    let throttled = 0;
    await page.route(api + "/ask", async route => {
      throttled += 1;
      assert.deepEqual(route.request().postDataJSON(), {
        project_id: "default", question: "What does this website do?",
      });
      assert.equal(route.request().headers().authorization, undefined);
      return route.fulfill({ status: 429, headers: { "Retry-After": "2" }, json: { detail: "Search rate limit exceeded" } });
    }, { times: 1 });
    const input = inline.getByLabel("Your question");
    const send = inline.getByRole("button", { name: "Send question" });
    const suggestion = inline.getByRole("button", { name: "What does this website do?" });
    await ask(inline);
    await inline.getByRole("status").filter({ hasText: /Too many requests. Wait at least/ }).waitFor();
    assert.equal(await input.inputValue(), "What does this website do?");
    assert.ok(await send.isDisabled());
    assert.ok(await suggestion.isDisabled());
    await input.press("Enter");
    await inline.getByRole("status").filter({ hasText: /You can try again now/ }).waitFor();
    assert.equal(throttled, 1);
    assert.ok(await suggestion.isEnabled());
    await input.press("Enter");
    await inline.getByText("This website provides a searchable FAQ.").waitFor();
    await page.close();
  }
});
