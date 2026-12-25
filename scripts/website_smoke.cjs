// Serve website/ as the HTTP root. No application services or model are required.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mkdir, readFile } = require("node:fs/promises");
const { chromium } = require("playwright-core");

test("homepage and documentation work on desktop, tablet and mobile", async t => {
  const origin = process.env.WEBSITE_URL || "http://127.0.0.1:4180";
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push("console: " + msg.text()); });
  page.on("response", res => { if (res.status() >= 400) errors.push(res.status() + " " + res.url()); });
  const output = process.env.WEBSITE_SCREENSHOTS;
  if (output) await mkdir(output, { recursive: true });
  async function capture(label) {
    if (output) await page.screenshot({ path: path.join(output, label + ".png") });
  }
  async function fits() {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), page.url());
  }
  for (const width of [1440, 1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 860 });
    for (const theme of ["light", "dark"]) {
      await page.goto(origin);
      await page.locator('[data-theme-choice="' + theme + '"]').click();
      await fits();
      assert.deepEqual(await page.locator("header nav.site-nav a").allTextContents(), ["Home", "Docs", "Demo", "GitHub"]);
      assert.equal(await page.locator('header nav.site-nav a[aria-current="page"]').textContent(), "Home");
      await capture("home-" + width + "-" + theme);
      await page.getByRole("link", { name: "Get started", exact: true }).click();
      await page.getByRole("heading", { level: 1, name: "Quick Start" }).waitFor();
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.deepEqual(await page.locator("header nav.site-nav a").allTextContents(), ["Home", "Docs", "Demo", "GitHub"]);
      assert.equal(await page.locator('header nav.site-nav a[aria-current="page"]').textContent(), "Docs");
      await fits();
      await capture("quick-start-" + width + "-" + theme);
      await page.goto(origin + "/docs/#api-reference");
      await page.getByRole("heading", { name: "REST API Reference", exact: true }).waitFor();
      await fits();
      await capture("api-" + width + "-" + theme);
    }
  }
  const menu = page.locator("#docs-menu-btn");
  await menu.click();
  await page.locator("#docs-search").fill("troubleshooting");
  assert.equal(await page.locator("#docs-nav a").count(), 1);
  for (const [query, expected] of [
    ["class", []],
    ["docs-figure", []],
    ["href", []],
    ["reset-password", ["Troubleshooting"]],
    ["test-search", ["REST API Reference"]],
    ["INTELLIFAQ_ENV_FILE", ["Installation & configuration"]],
    ["maintenance backup", ["Backup & restoration", "Upgrades & safe removal"]],
    ["intellifaq-update", ["Upgrades & safe removal"]],
  ]) {
    await page.locator("#docs-search").fill(query);
    assert.deepEqual(await page.locator("#docs-nav a").allTextContents(), expected, "docs search for " + query);
  }
  await page.keyboard.press("Escape");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.ok(await menu.evaluate(el => el === document.activeElement));
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.locator("#docs-search").fill("");
  await page.locator("#docs-nav a").nth(13).waitFor();
  const links = await page.locator("#docs-nav a").evaluateAll(els => els.map(el => [el.href, el.textContent]));
  assert.equal(links.length, 14);
  for (const [index, [url, title]] of links.entries()) {
    await page.goto(url);
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    const anchors = await page.locator("#docs-toc-list a").evaluateAll(els => els.map(el => el.hash));
    assert.ok(anchors.length);
    for (const anchor of anchors) assert.equal(await page.locator(anchor).count(), 1);
    await page.locator("#docs-toc-list a").last().click();
    await page.reload();
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    assert.equal(new URL(page.url()).hash, anchors.at(-1));
    const pager = await page.locator(".docs-pager a").evaluateAll(els => els.map(el => el.href));
    assert.deepEqual(pager, [links[index - 1], links[index + 1]].filter(Boolean).map(item => item[0]));
  }
  await page.goto(origin + "/docs/#quick-start");
  await page.getByRole("heading", { level: 1, name: "Quick Start" }).waitFor();
  const readme = await readFile(path.join(__dirname, "../README.md"), "utf8");
  const commands = readme.match(/^## Quick Start[^\n]*\n[\s\S]*?^```bash\n([\s\S]*?)\n```/m);
  assert.ok(commands, "README Quick Start shell instructions");
  assert.match(readme, /not published yet/i, "README must clearly mark official release assets as pending");
  assert.match(commands[1], /docker compose run --rm setup/, "README must document interactive setup");
  assert.match(commands[1], /docker compose up -d --wait/, "README must document compose startup");
  const renderedSetup = await page.locator(".docs-code code").first().textContent();
  assert.equal(renderedSetup, commands[1], "published Quick Starts must agree");
  const copy = page.locator("[data-copy]").first();
  await copy.click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), renderedSetup);
  await page.goto(origin);
  await page.locator("#demo-project").selectOption({ index: 1 });
  await page.locator("#demo-suggestions button").last().click();
  assert.equal(await page.locator("#demo-q").textContent(), await page.locator("#demo-input").inputValue());
  await page.locator("#demo-input").fill("zzzz");
  await page.locator("#demo-input").press("Enter");
  await page.getByText("No confident match in this project").waitFor();
  await page.getByRole("button", { name: "Copy code" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), (await page.locator("#hero-snippet").textContent()).trim());
  // Skip link, favicon, and Admin Dashboard Showcase tabs (click + keyboard + images)
  assert.equal(await page.locator("a.skip-link").getAttribute("href"), "#main-content");
  assert.equal(await page.locator('link[rel="icon"]').count(), 1);
  const showcaseTabs = page.locator('.showcase-tabs [role="tab"]');
  assert.equal(await showcaseTabs.count(), 3);
  await showcaseTabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await showcaseTabs.nth(1).getAttribute("aria-selected"), "true");
  await page.keyboard.press("End");
  assert.equal(await showcaseTabs.nth(2).getAttribute("aria-selected"), "true");
  await page.keyboard.press("Home");
  assert.equal(await showcaseTabs.nth(0).getAttribute("aria-selected"), "true");
  for (let i = 0; i < 3; i++) {
    await showcaseTabs.nth(i).click();
    const img = page.locator(".showcase-panel:not([hidden]) img");
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(el => el.complete ? null : new Promise(r => { el.addEventListener("load", r, { once: true }); el.addEventListener("error", r, { once: true }); }));
    assert.equal(await img.evaluate(el => el.naturalWidth), 1200, "showcase image " + i);
  }
  // System theme follows OS preference and reduced-motion disables smooth scrolling
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.locator('[data-theme-choice="system"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), "auto");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  for (const link of await page.locator("a").evaluateAll(els => els.map(el => el.href))) {
    const url = new URL(link);
    if (url.origin !== origin) { assert.equal(url.hostname, "github.com"); continue; }
    await page.goto(link);
    if (url.pathname.includes("/docs/") && url.hash) {
      assert.equal(await page.locator("#docs-nav [aria-current]").getAttribute("href"), url.hash);
    } else if (url.hash) assert.equal(await page.locator(url.hash).count(), 1);
  }
  assert.deepEqual(errors, []);
});
