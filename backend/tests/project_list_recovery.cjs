// The per-viewport CI database contains Visitor guide and Support from the preceding flows.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

test("recover the full project list before creating a third project", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const viewport = process.env.ONBOARDING_DEVICE === "mobile"
    ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const page = await browser.newPage({ viewport });
  const { promise: gate, resolve: release } = Promise.withResolvers();
  await page.route("**/admin/projects", async route => {
    await gate;
    await route.fulfill({ status: 503 });
  }, { times: 1 });
  await page.goto("http://127.0.0.1:4173/admin/");
  await page.getByLabel("Username").fill("ci");
  await page.getByLabel("Password").fill(process.env.WIDGET_TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const create = page.getByRole("button", { name: "Create project", exact: true });
  const newProject = page.getByRole("button", { name: "New project", exact: true });
  try {
    await page.getByText("Loading projects…", { exact: true }).waitFor();
    assert.equal(await create.count(), 0);
    assert.equal(await newProject.count(), 0);
  } finally {
    release();
  }
  const retry = page.getByRole("button", { name: "Retry loading projects" });
  await retry.waitFor();
  assert.equal(await create.count(), 0);
  assert.equal(await newProject.count(), 0);
  assert.equal(await page.getByRole("heading", { name: "Create your first website project" }).count(), 0);
  await retry.click();
  await page.getByRole("region", { name: "Project overview" }).waitFor();

  async function openDrawer() {
    const menu = page.getByRole("button", { name: "Open navigation menu" });
    if (await menu.isVisible() && (await menu.getAttribute("aria-expanded")) !== "true") {
      await menu.click();
    }
  }
  await openDrawer();
  const picker = page.getByRole("button", { name: "Website project" });
  const listbox = page.getByRole("listbox", { name: "Website project" });
  const options = listbox.getByRole("option");
  const optionNames = async () => {
    await picker.click();
    const names = await options.locator(".proj-switcher-name").allTextContents();
    await page.keyboard.press("Escape");
    return names;
  };
  await newProject.waitFor();
  await newProject.click();
  await create.waitFor();
  const original = await optionNames();
  assert.deepEqual(original.slice().sort(), ["Support", "Visitor guide"]);
  await page.getByLabel("New project name").fill("Third site");
  await create.click();
  await page.locator("#project-create-form").waitFor({ state: "hidden" });
  await openDrawer();
  await page.getByRole("heading", { name: "Third site", exact: true }).waitFor();
  assert.equal(await picker.locator(".proj-switcher-name").innerText(), "Third site");
  assert.deepEqual((await optionNames()).sort(), ["Support", "Third site", "Visitor guide"]);
  for (const label of original) {
    await openDrawer();
    await picker.click();
    await options.filter({ has: page.locator(".proj-switcher-name", { hasText: new RegExp("^" + label + "$") }) }).click();
    await openDrawer();
    await page.getByRole("heading", { name: label, exact: true }).waitFor();
  }
  await page.reload();
  await page.getByRole("region", { name: "Project overview" }).waitFor();
  await openDrawer();
  assert.equal((await optionNames()).length, 3);
});
