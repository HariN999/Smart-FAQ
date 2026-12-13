// Run against the built dashboard and the disposable two-project MongoDB fixture.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

test("drafts stay in the selected dashboard preview until explicitly saved", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const api = "http://127.0.0.1:8000";
  async function persisted(project) {
    const response = await fetch(api + "/projects/" + project + "/widget-settings");
    assert.equal(response.status, 200);
    return response.json();
  }
  const other = await persisted("saaram");
  for (const [device, width, height] of [["desktop", 1280, 800], ["mobile", 390, 844]]) {
    const initial = await persisted("default");
    const page = await browser.newPage({ viewport: { width, height } });
    const writes = [];
    page.on("request", req => {
      if (req.method() === "PUT" || req.url().endsWith("/ask")) writes.push(new URL(req.url()).pathname);
    });
    // Fail only the first list request to exercise recovery without losing the session.
    await page.route("**/admin/projects", route => route.fulfill({ status: 503 }), { times: 1 });
    await page.goto("http://127.0.0.1:4173");
    await page.getByLabel("Switch to admin mode").click();
    await page.getByLabel("Username").fill("ci");
    await page.getByLabel("Password").fill(process.env.WIDGET_TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Retry loading projects" }).click();
    const project = page.getByLabel("Website project");
    const frame = page.frameLocator('iframe[title="Inline FAQ preview"]');
    async function open(title) {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await frame.getByRole("heading", { name: title, exact: true }).waitFor();
    }
    const nav = page.getByRole("navigation", { name: "Project sections" });
    await page.getByRole("region", { name: "Project overview" }).waitFor();
    await nav.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, device + "-dashboard-overview.png") });
    await nav.getByRole("button", { name: "FAQs", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: /Existing FAQs/ }).waitFor();
    await nav.getByRole("button", { name: "Unanswered questions" }).click();
    await page.getByRole("button", { name: "Refresh" }).waitFor();
    await nav.getByRole("button", { name: "Integration" }).click();
    await page.getByRole("button", { name: "Copy code" }).waitFor();
    assert.equal(await page.getByLabel("Website project").inputValue(), "default");
    assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await open(initial.title);
    const title = "Visitor help (" + device + ")";
    const welcome = "Welcome! What would you like to know about this website?";
    await page.getByLabel("Widget title").fill(title);
    await page.getByLabel("Accent color").fill("#237164");
    await page.getByLabel("Welcome message").fill(welcome);
    await page.getByLabel("Suggested questions").fill("How does it work?\nWhere do I start?");
    await frame.getByRole("heading", { name: title }).waitFor();
    await frame.getByText(welcome).waitFor();
    await frame.getByRole("button", { name: "Where do I start?" }).waitFor();
    assert.equal(await frame.locator("html").evaluate(el => el.style.getPropertyValue("--faq-accent")), "#237164");
    assert.equal(await frame.getByLabel("Your question").isDisabled(), true);
    assert.deepEqual(await persisted("default"), initial);
    assert.deepEqual(await persisted("saaram"), other);
    const region = page.getByRole("region", { name: "Live widget preview" });
    await region.scrollIntoViewIfNeeded();
    const box = await region.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
    await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, device + "-dashboard-preview.png") });
    await page.getByRole("button", { name: "Discard edits" }).click();
    await frame.getByRole("heading", { name: initial.title }).waitFor();
    assert.equal(await frame.getByText("Where do I start?").count(), 0);
    await page.getByLabel("Widget title").fill("Unsaved title");
    await project.selectOption("saaram");
    await open(other.title);
    await project.selectOption("default");
    await open(initial.title);
    assert.deepEqual(writes, []);
    await page.getByLabel("Widget title").fill(title);
    await page.getByRole("button", { name: "Save settings" }).click();
    await page.getByText("Saved. Widgets will use these settings when reloaded.").waitFor();
    assert.deepEqual(await persisted("default"), { ...initial, title });
    assert.deepEqual(await persisted("saaram"), other);
    assert.deepEqual(writes, ["/admin/projects/default/widget-settings"]);
    await page.close();
  }
});
