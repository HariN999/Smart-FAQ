// Runs after onboarding in each viewport's disposable database.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

test("FAQ filters combine text and publication state within one project", async t => {
  const device = process.env.ONBOARDING_DEVICE;
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const viewport = device === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const page = await browser.newPage({ viewport });
  await page.goto("http://127.0.0.1:4173/admin/");
  await page.getByLabel("Username").fill("ci");
  await page.getByLabel("Password").fill(process.env.WIDGET_TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  async function openDrawer() {
    const menu = page.getByRole("button", { name: "Open navigation menu" });
    if (await menu.isVisible() && (await menu.getAttribute("aria-expanded")) !== "true") {
      await menu.click();
    }
  }
  const picker = page.getByRole("button", { name: "Website project" });
  const projectId = () => picker.getAttribute("data-project-id");
  async function selectProject(id) {
    await openDrawer();
    await picker.click();
    await page.getByRole("listbox", { name: "Website project" }).locator(`[data-value="${id}"]`).click();
  }
  await page.getByRole("region", { name: "Project overview" }).waitFor();
  await openDrawer();
  await page.getByRole("navigation", { name: "Project sections" }).waitFor();
  const firstProject = await projectId();
  await page.getByRole("button", { name: "New project", exact: true }).click();
  await page.getByLabel("New project name").fill("Support");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Create project" }).waitFor({ state: "hidden" });
  await openDrawer();
  await page.getByRole("heading", { name: "Support", exact: true }).waitFor();
  const closeMenu = page.getByRole("button", { name: "Close navigation menu" });
  if (await closeMenu.isVisible()) await closeMenu.click();
  await page.getByRole("button", { name: "Manage FAQs" }).click();
  await page.getByText("No FAQs yet. Add your first one above!").waitFor();
  const button = name => page.getByRole("button", { name: ["Publish", "Unpublish", "Edit", "Delete"].includes(name) ? new RegExp("^" + name + " FAQ:") : name, exact: true });
  const count = (shown, total) => page.getByText(`Showing ${shown} of ${total} FAQs`, { exact: true }).waitFor();
  async function add(question, answer) {
    await page.getByLabel("New FAQ question").fill(question);
    await page.getByLabel("New FAQ answer").fill(answer);
    await page.getByRole("button", { name: /Add FAQ/ }).click();
    await page.getByText(question, { exact: true }).waitFor();
  }
  await add("Where is support?", "At the help desk.");
  await button("Publish").click();
  await button("Unpublish").waitFor();
  await add("When can I call?", "Support is open weekdays.");
  await count(2, 2);

  let reads = 0;
  page.on("request", req => {
    if (req.method() === "GET" && new URL(req.url()).pathname === "/admin/faqs") reads++;
  });
  const search = page.getByRole("searchbox", { name: "Search questions and answers" });
  const filter = page.getByLabel("Publication status");
  await search.fill("  SUPPORT ");
  await count(2, 2);
  await search.press("Tab");
  assert.equal(await filter.evaluate(el => el === document.activeElement), true);
  // Native select typeahead also works on macOS, where End does not change the selection.
  await filter.press("d");
  assert.equal(await filter.inputValue(), "draft");
  await count(1, 2);
  await page.getByText("When can I call?", { exact: true }).waitFor();
  await filter.selectOption("published");
  await page.getByText("Where is support?", { exact: true }).waitFor();
  assert.equal(reads, 0);
  await search.scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, device + "-faq-search.png") });
  await filter.selectOption("draft");
  await button("Edit").click();
  assert.ok(await search.isDisabled());
  await page.getByLabel("Answer", { exact: true }).fill("Weekdays only.");
  await button("Save").click();
  await count(0, 2);
  await button("Clear filters").click();
  await count(2, 2);
  await filter.selectOption("draft");
  await button("Publish").click();
  await count(0, 2);
  await filter.selectOption("published");
  await search.fill("weekdays");
  await count(1, 2);
  page.once("dialog", dialog => dialog.accept());
  await button("Delete").click();
  await count(0, 1);
  await selectProject(firstProject);
  await count(1, 1);
  assert.equal(await search.inputValue(), "");
  assert.equal(await filter.inputValue(), "all");
  await search.fill("support");
  await count(0, 1);
});
