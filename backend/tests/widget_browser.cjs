// Run with playwright-core and Google Chrome (also exercised in repository CI).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

const service = "https://faq.example/widget/";
const assets = path.join(__dirname, "../static/widget");

for (const [project, width] of [["saaram", 1280], ["researchcompass", 320]]) {
  test(`floating FAQ on ${project} at ${width}px`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 480 } });
    page.setDefaultTimeout(5000);
    const requests = [];
    // Separate host and service origins. Serve the real widget files and stub /ask.
    await page.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname === `${project}.example`) {
        const loader = `<script src="${service}loader.js" data-project-id="${project}"></script>`;
        return route.fulfill({ contentType: "text/html", body: `
          <!doctype html><style>button, iframe { display:none }</style>
          <script src="${service}loader.js"></script>${loader}${loader}<body>Host</body>` });
      }
      if (url.origin !== "https://faq.example") return route.abort();
      if (url.pathname === "/ask") {
        requests.push(request.postDataJSON());
        return route.fulfill({ json: { answer: `Answer for ${project}` } });
      }
      const file = url.pathname === "/widget/" ? "index.html" : path.basename(url.pathname);
      return route.fulfill({ path: path.join(assets, file) });
    });

    await page.goto(`https://${project}.example/`);
    const open = page.getByRole("button", { name: "Open website FAQ" });
    await open.waitFor();
    assert.equal(await page.locator("#smartfaq-launcher").count(), 1);
    assert.equal(await page.locator("iframe").count(), 0);
    await open.press("Enter");
    const panel = page.getByRole("dialog");
    const box = await panel.boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 480);
    const frame = page.frameLocator("iframe");
    const question = frame.getByLabel("Your question");
    await question.fill("What does this do?");
    await question.press("Enter");
    await frame.getByText(`Answer for ${project}`).waitFor();
    assert.deepEqual(requests, [{ project_id: project, question: "What does this do?" }]);
    await question.press("Escape");
    await open.waitFor();
    assert.ok(await open.evaluate((el) => el.matches(":focus")));
    await open.click();
    await frame.getByText(`Answer for ${project}`).waitFor();
    await page.getByRole("button", { name: "Minimize FAQ" }).click();
    await open.click();
    assert.equal(await question.inputValue(), "What does this do?");
    await page.getByRole("button", { name: "Close and clear FAQ" }).click();
    assert.equal(await page.locator("iframe").count(), 0);
    await open.click();
    assert.equal(await question.inputValue(), "");
  });
}
