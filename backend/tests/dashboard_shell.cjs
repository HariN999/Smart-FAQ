// Screenshots of actual baseline and candidate production builds. Fixture API only.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

const before = process.env.FOUNDATIONS_BEFORE_URL;
const after = process.env.FOUNDATIONS_AFTER_URL;
const output = process.env.FOUNDATIONS_SCREENSHOTS;
const longName = "International Documentation and Customer Support — RegionalWebsiteProject";
const projects = [{ _id: "default", name: "Visitor guide" }, { _id: "regional", name: longName }];
const settings = { title: "Visitor guide", welcome: "How can we help?", accent: "#6044b8", foreground: "#ffffff", suggestions: [] };
const rows = {
  default: [
    { _id: "one", question: "When does support open?", answer: "Weekdays, nine to five.", published: true },
    { _id: "two", question: "How do I update my account?", answer: "Open account settings.", published: false },
  ],
  regional: [{ _id: "three", question: "Where is the regional office?", answer: "On the second floor.", published: true }],
};
const groups = {
  default: [{ id: "inbox-one", question: "How do I contact the team?", count: 2, received_at: "2026-12-19T00:00:00Z" }],
};

async function fixture(page, origin, { empty = false, failFirstList = null, firstCounts = null, failRegional = false } = {}) {
  let items = empty ? [] : [...projects];
  let listAttempts = 0;
  const reads = [];
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/admin/login") {
      return route.fulfill({ json: { access_token: "fixture-token", expires_at: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.pathname === "/admin/projects") {
      if (req.method() === "POST") {
        const project = { _id: "first-created", name: req.postDataJSON().name };
        items = [...items, project];
        return route.fulfill({ json: project });
      }
      if (++listAttempts === 1 && failFirstList) {
        await failFirstList;
        return route.fulfill({ status: 503 });
      }
      return route.fulfill({ json: items });
    }
    if (url.pathname === "/admin/faqs" || url.pathname === "/admin/unanswered-questions") {
      const id = url.searchParams.get("project_id");
      reads.push({ id, path: url.pathname });
      if (firstCounts && id === "default") await firstCounts;
      if (id === "regional" && url.pathname === "/admin/faqs" && failRegional) {
        failRegional = false;
        return route.fulfill({ status: 503 });
      }
      return route.fulfill({ json: (url.pathname === "/admin/faqs" ? rows : groups)[id] || [] });
    }
    if (/^\/projects\/[^/]+\/widget-settings$/.test(url.pathname)) return route.fulfill({ json: settings });
    return route.continue();
  });
  return reads;
}

async function login(page, origin) {
  await page.goto(origin + "/admin/");
  await page.getByLabel("Username").fill("fixture-admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function counts(page, expected) {
  await page.waitForFunction(values => {
    const cells = [...document.querySelectorAll(".overview-counts dd")];
    return cells.length === 4 && cells.every((cell, i) => Number(cell.textContent) === values[i]);
  }, expected);
}

async function fit(page) {
  const measure = await page.evaluate(() => {
    const out = [...document.querySelectorAll("button,input,select,textarea")].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden" && !el.closest("[inert]"))
      .flatMap(el => {
        const r = el.getBoundingClientRect();
        const card = el.closest(".card, .section-nav");
        const c = card?.getBoundingClientRect();
        return r.left < -1 || r.right > innerWidth + 1 || r.height < 43.5 ||
          (c && (r.left < c.left - 1 || r.right > c.right + 1)) ? [el.textContent.trim() || el.tagName] : [];
      });
    return { width: innerWidth, scroll: document.documentElement.scrollWidth, out };
  });
  assert.ok(measure.scroll <= measure.width, JSON.stringify(measure));
  assert.deepEqual(measure.out, [], JSON.stringify(measure));
}

async function context(page, name) {
  await openDrawer(page);
  await page.getByRole("region", { name: "Current project" }).getByRole("heading", { name, exact: true }).waitFor();
}

async function openDrawer(page) {
  const menu = page.getByRole("button", { name: "Open navigation menu" });
  if (await menu.isVisible() && (await menu.getAttribute("aria-expanded")) !== "true") {
    await menu.click();
  }
}
async function projectId(page) {
  await openDrawer(page);
  return page.getByRole("button", { name: "Website project" }).getAttribute("data-project-id");
}
async function selectProject(page, value) {
  await openDrawer(page);
  await page.getByRole("button", { name: "Website project" }).click();
  await page.locator(`[role="option"][data-value="${value}"]`).click();
}

test("dashboard and first-project before/after screenshots at 320, 375, 768 and 1280px", async t => {
  assert.ok(after && output, "Set fixture server and screenshot paths");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const width of [320, 375, 768, 1280]) {
    for (const [version, origin] of [["before", before], ["after", after]]) {
      if (!origin) continue;
      for (const empty of [true, false]) {
        const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
        try {
          await fixture(page, origin, { empty });
          await login(page, origin);
          const screenshot = label => page.screenshot({
            path: path.join(output, `shell-${version}-${width}-${label}.png`),
            fullPage: true, animations: "disabled",
          });
          if (empty) {
            await page.getByRole("heading", { name: "Create your first website project" }).waitFor();
            await screenshot("first-project");
            if (version === "after") {
              await fit(page);
              assert.equal(await page.getByRole("navigation", { name: "Project sections" }).count(), 0);
              assert.ok(await page.getByRole("button", { name: "Create project" }).isDisabled());
            }
            await page.getByLabel("New project name").fill("First website");
            await page.getByRole("button", { name: "Create project" }).click();
            await counts(page, [0, 0, 0, 0]);
            await page.getByRole("region", { name: "Project overview" }).getByText(/write your first question and answer/i).waitFor();
            await screenshot("new-project-overview");
            if (version === "after") {
              await context(page, "First website");
              await fit(page);
              assert.equal(await projectId(page), "first-created");
            }
          } else {
            await counts(page, [2, 1, 1, 1]);
            if (version === "after") {
              assert.match(await page.locator(".overview-next p").textContent(), /Review unanswered questions to identify gaps/);
              assert.equal(await page.locator(".overview-actions button").first().textContent(), "Review unanswered questions");
              await openDrawer(page);
              const ratios = await page.evaluate(() => {
                const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(x => x / 255)
                  .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
                  .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
                const ratio = (a, b) => {
                  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
                  return (values[0] + .05) / (values[1] + .05);
                };
                const activeEl = document.querySelector(".section-nav button[aria-current]");
                const nav = getComputedStyle(activeEl);
                const railBg = getComputedStyle(document.querySelector(".adm-sidebar")).backgroundColor;
                const primary = getComputedStyle(document.querySelector(".overview-actions button"));
                const metric = document.querySelector(".metric-published");
                return {
                  activeBg: nav.backgroundColor,
                  activeBorderWidth: nav.borderTopWidth,
                  activeText: ratio(nav.color, railBg),
                  primaryText: ratio(primary.color, primary.backgroundColor),
                  metricText: ratio(getComputedStyle(metric.querySelector("dt")).color, getComputedStyle(metric).backgroundColor),
                };
              });
              assert.equal(ratios.activeBg, "rgba(0, 0, 0, 0)", "Active nav item must not have a colored rectangular background");
              assert.equal(ratios.activeBorderWidth, "0px", "Active nav item must not have a rectangular border");
              assert.ok(ratios.activeText >= 4.5 &&
                ratios.primaryText >= 4.5 && ratios.metricText >= 4.5, JSON.stringify(ratios));
              console.log("Dashboard contrast at", width, "px:", ratios);
              const closeBtn = page.getByRole("button", { name: "Close navigation menu" });
              if (await closeBtn.isVisible()) {
                await closeBtn.click();
                const menuBtn = page.getByRole("button", { name: "Open navigation menu" });
                assert.ok(await menuBtn.evaluate(el => el === document.activeElement), "Closing drawer restores focus to Menu button");
                await menuBtn.click();
                await page.keyboard.press("Escape");
                assert.ok(await menuBtn.evaluate(el => el === document.activeElement), "Escape restores focus to Menu button");
              }
            }
            await screenshot("overview");
            await selectProject(page, "regional");
            await counts(page, [1, 1, 0, 0]);
            await openDrawer(page);
            await page.getByRole("heading", { name: longName, exact: true }).waitFor();
            await screenshot("long-project");
            if (version === "after") {
              await fit(page);
              await context(page, longName);
              await openDrawer(page);
              const picker = page.getByRole("button", { name: "Website project" });
              await picker.click();
              const listbox = page.getByRole("listbox", { name: "Website project" });
              assert.equal(await listbox.getByRole("option").count(), 2);
              await page.keyboard.press("Escape");
              assert.ok(await picker.evaluate(el => el === document.activeElement), "Escape restores focus to switcher");
              const nav = page.getByRole("navigation", { name: "Project sections" });
              assert.equal(await nav.getByRole("button").count(), 6);
              await nav.getByRole("button", { name: "Overview" }).focus();
              await page.keyboard.press("Tab");
              const faqButton = nav.getByRole("button", { name: "FAQs", exact: true });
              assert.ok(await faqButton.evaluate(el => el === document.activeElement && el.matches(":focus-visible") &&
                parseFloat(getComputedStyle(el).outlineWidth) >= 2));
              await page.keyboard.press("Enter");
              const heading = page.locator("#section-heading");
              assert.equal(await heading.textContent(), "FAQs");
              assert.ok(await heading.evaluate(el => el === document.activeElement));
              await openDrawer(page);
              assert.equal(await faqButton.getAttribute("aria-current"), "page");
              assert.equal(await nav.locator("[aria-current]").count(), 1);
              const closeBtn = page.getByRole("button", { name: "Close navigation menu" });
              if (await closeBtn.isVisible()) {
                await closeBtn.click();
                const menuBtn = page.getByRole("button", { name: "Open navigation menu" });
                assert.ok(await menuBtn.evaluate(el => el === document.activeElement), "Closing drawer restores focus to Menu button");
                await menuBtn.click();
                await page.keyboard.press("Escape");
                assert.ok(await menuBtn.evaluate(el => el === document.activeElement), "Escape restores focus to Menu button");
              }
              await page.getByText("Where is the regional office?", { exact: true }).waitFor();
              await fit(page);
              for (const name of ["Unanswered questions", "Integration", "Settings"]) {
                await openDrawer(page);
                await nav.getByRole("button", { name, exact: true }).click();
                assert.equal(await heading.textContent(), name);
                assert.ok(await heading.evaluate(el => el === document.activeElement));
                await context(page, longName);
                await openDrawer(page);
                assert.equal(await nav.getByRole("button", { name, exact: true }).getAttribute("aria-current"), "page");
                const close = page.getByRole("button", { name: "Close navigation menu" });
                if (await close.isVisible()) await close.click();
                if (name === "Integration") await page.getByLabel("Custom accent color").waitFor();
                if (name === "Settings") await page.getByRole("button", { name: "Open Integration" }).waitFor();
                await fit(page);
              }
              await openDrawer(page);
              await page.getByRole("button", { name: "New project", exact: true }).click();
              assert.ok(await page.getByLabel("New project name").evaluate(el => el === document.activeElement));
              await fit(page);
              await screenshot("project-creation");
              await page.getByRole("button", { name: "Cancel", exact: true }).click();
              assert.ok(await page.getByRole("button", { name: "New project", exact: true }).evaluate(el => el === document.activeElement));
            }
          }
        } finally {
          await page.close();
        }
      }
    }
  }
});

test("project-list and count recovery, no redundant reads, and guarded project switches", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
  const list = Promise.withResolvers();
  const loading = Promise.withResolvers();
  const reads = await fixture(page, after, { failFirstList: list.promise, firstCounts: loading.promise, failRegional: true });
  await login(page, after);
  await page.getByText("Loading projects…", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "New project" }).count(), 0);
  list.resolve();
  await page.getByRole("alert").filter({ hasText: "Could not load projects" }).waitFor();
  await page.getByRole("button", { name: "Retry loading projects" }).click();
  await page.getByText("Loading project counts…", { exact: true }).waitFor();
  await openDrawer(page);
  const picker = page.getByRole("button", { name: "Website project" });
  await picker.focus();
  assert.equal(await page.locator(".overview-counts").count(), 0);
  loading.resolve();
  await counts(page, [2, 1, 1, 1]);
  assert.ok(await picker.evaluate(el => el === document.activeElement), "Background loading must not move focus");
  const initialReads = reads.length;
  const nav = page.getByRole("navigation", { name: "Project sections" });
  const open = async name => {
    await openDrawer(page);
    await nav.getByRole("button", { name, exact: true }).click();
  };
  await open("FAQs");
  const question = page.getByLabel("New FAQ question");
  await question.fill("Unfinished question");
  await open("Overview");
  await open("FAQs");
  assert.equal(await question.inputValue(), "Unfinished question", "Section changes preserve same-project form");
  assert.equal(reads.length, initialReads, "Section navigation must share existing list reads");
  page.once("dialog", async dialog => {
    assert.match(dialog.message(), /unfinished edits/i);
    await dialog.dismiss();
  });
  await selectProject(page, "regional");
  assert.equal(await projectId(page), "default");
  assert.equal(await question.inputValue(), "Unfinished question");
  assert.equal(reads.length, initialReads);
  page.once("dialog", async dialog => {
    assert.match(dialog.message(), /unfinished edits/i);
    await dialog.accept();
  });
  await selectProject(page, "regional");
  await context(page, longName);
  await openDrawer(page);
  assert.equal(await nav.getByRole("button", { name: "FAQs", exact: true }).getAttribute("aria-current"), "page");
  await open("Overview");
  const alert = page.getByRole("alert").filter({ hasText: "Could not load project counts" });
  await alert.waitFor();
  assert.equal(await page.locator(".overview-counts").count(), 0);
  await alert.getByRole("button", { name: "Retry counts" }).click();
  await counts(page, [1, 1, 0, 0]);
  assert.equal(reads.filter(read => read.id === "regional" && read.path === "/admin/faqs").length, 2);
  assert.equal(reads.filter(read => read.id === "regional" && read.path === "/admin/unanswered-questions").length, 1);
  await open("FAQs");
  assert.equal(await question.inputValue(), "", "Confirmed switch resets the project form");
  await page.getByText("Where is the regional office?", { exact: true }).waitFor();
  assert.equal(await page.getByText("When does support open?", { exact: true }).count(), 0);
  await fit(page);
});

test("inline and floating snippets use the public origin while admin requests stay on the service", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const publicOrigin of [null, "https://public.example:8443"]) {
    const page = await browser.newPage();
    const unexpectedRequests = [];
    page.on("request", req => {
      if (new URL(req.url()).origin !== after) unexpectedRequests.push(req.url());
    });
    await fixture(page, after);
    if (publicOrigin) {
      await page.route(after + "/admin/projects", route => route.fulfill({
        json: projects.map(project => ({ ...project, public_widget_origin: publicOrigin })),
      }));
    }
    await login(page, after);
    await page.getByRole("navigation").getByRole("button", { name: "Integration" }).click();
    for (const mode of ["floating", "inline"]) {
      const label = mode === "floating" ? "Floating button" : "Inline embed";
      await page.getByRole("button", { name: label, exact: true }).click();
      const code = await page.getByRole("region", { name: "Integration", exact: true }).getByRole("tabpanel").getByRole("textbox").inputValue();
      const src = new URL(code.match(/src="([^"]+)"/)[1]);
      assert.equal(src.origin, publicOrigin || after);
      assert.equal(src.pathname, mode === "inline" ? "/widget/" : "/widget/loader.js");
      assert.ok(!code.includes("data-title"), "Stable snippet must omit editable widget title");
    }
    assert.deepEqual(unexpectedRequests, []);
    await page.close();
  }
});
