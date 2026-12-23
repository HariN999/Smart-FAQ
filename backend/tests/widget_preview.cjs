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
    await page.getByRole("heading", { name: "Sign in to IntelliFAQ" }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/admin/");
    assert.equal(await page.getByLabel("Your question").count(), 0);
    await page.getByLabel("Username").fill("ci");
    await page.getByLabel("Password").fill(process.env.WIDGET_TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Retry loading projects" }).click();
    async function openDrawer() {
      const menu = page.getByRole("button", { name: "Open navigation menu" });
      if (await menu.isVisible() && (await menu.getAttribute("aria-expanded")) !== "true") {
        await menu.click();
      }
    }
    const project = page.getByRole("button", { name: "Website project" });
    const projectId = () => project.getAttribute("data-project-id");
    async function selectProject(id) {
      await openDrawer();
      await project.click();
      await page.getByRole("listbox", { name: "Website project" }).locator(`[data-value="${id}"]`).click();
    }
    const frame = page.frameLocator('iframe[title="Inline widget preview"]');
    async function open(title) {
      await openDrawer();
      await page.getByRole("button", { name: "Integration", exact: true }).click();
      await page.getByRole("button", { name: "Inline embed", exact: true }).click();
      await frame.getByRole("heading", { name: title, exact: true }).waitFor();
    }
    const nav = page.getByRole("navigation", { name: "Project sections" });
    await page.getByRole("region", { name: "Project overview" }).waitFor();
    await openDrawer();
    await nav.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, device + "-dashboard-overview.png") });
    await nav.getByRole("button", { name: "FAQs", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: /Existing FAQs/ }).waitFor();
    await openDrawer();
    await nav.getByRole("button", { name: "Unanswered questions" }).click();
    await page.getByRole("button", { name: "Refresh" }).waitFor();
    await openDrawer();
    await nav.getByRole("button", { name: "Integration" }).click();
    await page.getByRole("button", { name: "Copy code" }).waitFor();
    await openDrawer();
    assert.equal(await projectId(), "default");
    assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await open(initial.title);
    const title = "Visitor help (" + device + ")";
    const welcome = "Welcome! What would you like to know about this website?";
    await page.getByLabel("Widget title").fill(title);
    await page.getByLabel("Custom accent color").fill("#237164");
    await page.getByLabel("Welcome message").fill(welcome);
    await page.getByLabel("Suggested questions (one per line, max 5)").fill("How does it work?\nWhere do I start?");
    await frame.getByRole("heading", { name: title }).waitFor();
    await frame.getByText(welcome).waitFor();
    await frame.getByRole("button", { name: "Where do I start?" }).waitFor();
    assert.equal(await frame.locator("html").evaluate(el => el.style.getPropertyValue("--faq-accent")), "#237164");
    assert.equal(await frame.getByLabel("Your question").isDisabled(), true);
    assert.deepEqual(await persisted("default"), initial);
    assert.deepEqual(await persisted("saaram"), other);
    const region = page.getByRole("region", { name: "Simulated customer website preview" });
    await region.scrollIntoViewIfNeeded();
    const box = await region.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
    await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, device + "-dashboard-preview.png") });
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await frame.getByRole("heading", { name: initial.title }).waitFor();
    assert.equal(await frame.getByText("Where do I start?").count(), 0);
    await page.getByLabel("Widget title").fill("Unsaved title");
    page.once("dialog", async dialog => {
      assert.match(dialog.message(), /unfinished edits/i);
      await dialog.dismiss();
    });
    await selectProject("saaram");
    await openDrawer();
    assert.equal(await projectId(), "default");
    assert.equal(await page.getByLabel("Widget title").inputValue(), "Unsaved title");
    page.once("dialog", async dialog => {
      assert.match(dialog.message(), /unfinished edits/i);
      await dialog.accept();
    });
    await selectProject("saaram");
    await open(other.title);
    await selectProject("default");
    await open(initial.title);
    assert.deepEqual(writes, []);
    await page.getByLabel("Widget title").fill(title);
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("Saved. Widgets will use these settings when reloaded.").waitFor();
    assert.deepEqual(await persisted("default"), { ...initial, title });
    assert.deepEqual(await persisted("saaram"), other);
    assert.deepEqual(writes, ["/admin/projects/default/widget-settings"]);
    await page.reload();
    await page.getByRole("region", { name: "Project overview" }).waitFor();
    await openDrawer();
    await page.getByRole("navigation", { name: "Project sections" }).waitFor();
    await page.getByRole("button", { name: "Logout" }).click();
    await page.reload();
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    assert.equal(await page.getByRole("navigation", { name: "Project sections" }).count(), 0);
    await page.close();
  }
});

test("Overview shares list reads and follows the selected project's FAQ and review lifecycle", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:4173/admin/");
  await page.getByLabel("Username").fill("ci");
  await page.getByLabel("Password").fill(process.env.WIDGET_TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const overview = page.getByRole("region", { name: "Project overview" });
  const nav = page.getByRole("navigation", { name: "Project sections" });
  const openOverview = () => nav.getByRole("button", { name: "Overview" }).click();
  async function counts(expected) {
    await page.waitForFunction(values => {
      const cells = [...document.querySelectorAll(".overview-counts dd")];
      return cells.length === 4 && cells.every((cell, i) => Number(cell.textContent) === values[i]);
    }, expected);
  }
  await counts([1, 1, 0, 0]);
  await page.getByRole("button", { name: "New project", exact: true }).click();
  await page.getByLabel("New project name").fill("Overview lifecycle");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("region", { name: "Current project" }).getByRole("heading", { name: "Overview lifecycle" }).waitFor();
  await counts([0, 0, 0, 0]);
  await overview.getByText("Open Manage FAQs to write your first question and answer. It will be saved as a draft.").waitFor();
  const id = await page.getByRole("button", { name: "Website project" }).getAttribute("data-project-id");
  const reads = [];
  page.on("request", req => {
    if (req.method() === "GET" && /\/admin\/(faqs|unanswered-questions)\?/.test(req.url())) reads.push(req.url());
  });
  await overview.getByRole("button", { name: "Get integration code" }).click();
  await page.getByRole("button", { name: "Copy code" }).waitFor();
  await openOverview();
  await overview.getByRole("button", { name: "Manage FAQs" }).click();
  assert.equal(reads.length, 0);
  await page.getByPlaceholder("Question", { exact: true }).fill("Where is the manual?");
  await page.getByPlaceholder("Answer", { exact: true }).fill("On the help page.");
  await page.getByRole("button", { name: /Add FAQ/ }).click();
  await openOverview();
  await counts([1, 0, 1, 0]);
  await overview.getByRole("button", { name: "Manage FAQs" }).click();
  await page.getByRole("button", { name: /^Publish(?: FAQ)?:/ }).click();
  await openOverview();
  await counts([1, 1, 0, 0]);
  await overview.getByRole("button", { name: "Manage FAQs" }).click();
  await page.getByRole("button", { name: /^Unpublish(?: FAQ)?:/ }).click();
  await openOverview();
  await counts([1, 0, 1, 0]);
  await overview.getByRole("button", { name: "Manage FAQs" }).click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: /Delete/ }).click();
  await openOverview();
  await counts([0, 0, 0, 0]);
  for (let i = 0; i < 2; i++) {
    const res = await page.request.post("http://127.0.0.1:8000/ask", { data: { project_id: id, question: "When is opening day?" } });
    assert.ok(res.ok());
  }
  await overview.getByRole("button", { name: "Review unanswered questions" }).click();
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByText("Asked 2 times").waitFor();
  await openOverview();
  await counts([0, 0, 0, 1]);
  await overview.getByRole("button", { name: "Review unanswered questions" }).click();
  await page.getByRole("button", { name: "Create draft FAQ" }).click();
  await page.getByLabel("Answer", { exact: true }).fill("On Monday.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await openOverview();
  await counts([1, 0, 1, 0]);
  await page.route("**/admin/faqs?project_id=default", route => route.fulfill({ status: 503 }), { times: 1 });
  await page.getByRole("button", { name: "Website project" }).click();
  await page.getByRole("listbox", { name: "Website project" }).locator('[data-value="default"]').click();
  await overview.getByRole("button", { name: "Retry counts" }).click();
  await counts([1, 1, 0, 0]);
});
