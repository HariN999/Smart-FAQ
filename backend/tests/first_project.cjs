// CI starts the API with an empty disposable database for each viewport.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

test("a first-time admin can resume a draft, publish it and copy the project script", async (t) => {
  const device = process.env.ONBOARDING_DEVICE;
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const viewport = device === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const context = await browser.newContext({ viewport, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4173/admin/");
  await page.getByLabel("Username").fill("ci");
  await page.getByLabel("Password").fill(process.env.WIDGET_TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  await page.getByRole("heading", { name: "Create your first website project" }).waitFor();
  await page.getByLabel("New project name").fill("Visitor guide");
  await page.getByRole("button", { name: "Create project" }).click();
  const overview = page.getByRole("region", { name: "Project overview" });
  await overview.getByText(/write your first question and answer/).waitFor();
  const menu = page.getByRole("button", { name: "Open navigation menu" });
  if (await menu.isVisible()) await menu.click();
  const project = await page.getByRole("button", { name: "Website project" }).getAttribute("data-project-id");
  const closeMenu = page.getByRole("button", { name: "Close navigation menu" });
  if (await closeMenu.isVisible()) await closeMenu.click();
  assert.ok(project);
  await overview.getByRole("button", { name: "Manage FAQs" }).click();
  await page.getByLabel("New FAQ question").fill("When do you open?");
  await page.getByLabel("New FAQ answer").fill("We open at nine.");
  await page.getByRole("button", { name: /Add FAQ/ }).click();
  await page.getByRole("button", { name: /^Publish(?: FAQ)?:/ }).waitFor();

  await page.reload();
  await overview.getByText(/Your drafts are saved/).waitFor();
  await overview.getByRole("button", { name: "Manage FAQs" }).click();
  await page.getByRole("button", { name: /^Publish(?: FAQ)?:/ }).click();
  const next = page.getByRole("button", { name: "Get floating widget script" });
  await next.scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, device + "-first-publication.png") });
  await next.click();
  assert.equal(await page.getByRole("button", { name: "Floating button", exact: true }).getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "Copy code" }).click();
  await page.getByText("Copied.", { exact: true }).waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes('data-project-id="' + project + '"'));
  assert.match(copied, /\/widget\/loader\.js/);

  await page.reload();
  await overview.getByText(/Your widget can answer a published FAQ/).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Create your first website project" }).count(), 0);
});
