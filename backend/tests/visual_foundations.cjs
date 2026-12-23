// Actual built UI, deterministic fixture API. No production credentials/database.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

const output = process.env.FOUNDATIONS_SCREENSHOTS;
const before = process.env.FOUNDATIONS_BEFORE_URL;
const after = process.env.FOUNDATIONS_AFTER_URL;
const widths = [320, 375, 768, 1280];

const faqs = [
  { _id: "one", question: "When does support open?", answer: "Our support team is available on weekdays from 9 am to 5 pm.", published: true },
  { _id: "two", question: "How do I update my account?", answer: "Visit your account settings to update your information.", published: false },
];
const settings = { title: "Visitor guide", accent: "#6044b8", welcome: "How can we help?", suggestions: ["When does support open?"] };

async function fixture(page, origin, external) {
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.href);
      return route.abort();
    }
    if (url.pathname === "/admin/login") {
      const credentials = route.request().postDataJSON();
      if (credentials.password === "fixture-throttle") return route.fulfill({ status: 429, json: {} });
      if (credentials.password !== "fixture-only") return route.fulfill({ status: 401, json: {} });
      return route.fulfill({ json: { access_token: "fixture-token", expires_at: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.pathname === "/admin/projects") return route.fulfill({ json: [{ _id: "default", name: "Visitor guide" }] });
    if (url.pathname === "/admin/faqs") return route.fulfill({ json: faqs });
    if (url.pathname === "/admin/unanswered-questions") return route.fulfill({ json: [
      { id: "inbox-one", question: "How do I contact the team?", count: 2, received_at: "2026-12-19T00:00:00Z" },
    ] });
    if (url.pathname === "/projects/default/widget-settings") return route.fulfill({ json: settings });
    return route.continue();
  });
}

async function withinPage(page, checkTargets = true) {
  const result = await page.evaluate(({ checkTargets }) => {
    const visible = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
    const controls = [...document.querySelectorAll("button,input,select,textarea,summary")].filter(visible);
    const out = controls.flatMap(el => {
      const rect = el.getBoundingClientRect();
      const card = el.closest(".faq-item, .card");
      const bounds = card?.getBoundingClientRect();
      if (rect.left < -1 || rect.right > innerWidth + 1 ||
          (bounds && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)) ||
          (checkTargets && rect.height < 43.5)) return [el.textContent.trim() || el.getAttribute("name") || el.tagName];
      return [];
    });
    return { scrollWidth: document.documentElement.scrollWidth, viewport: innerWidth, out };
  }, { checkTargets });
  assert.ok(result.scrollWidth <= result.viewport, JSON.stringify(result));
  assert.deepEqual(result.out, [], "Controls should fit in cards and viewport and have 44px height");
}

async function visibleFocus(locator) {
  assert.ok(await locator.evaluate(el => {
    const style = getComputedStyle(el);
    return el === document.activeElement && el.matches(":focus-visible") &&
      style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
  }), "Expected an explicit keyboard focus outline");
}

async function contrast(page) {
  const ratios = await page.evaluate(() => {
    const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number);
    const luminance = value => rgb(value).map(v => v / 255).map(v =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => {
      const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (values[0] + .05) / (values[1] + .05);
    };
    const button = getComputedStyle(document.querySelector(".admin-login .button"));
    const field = document.querySelector("input");
    const input = getComputedStyle(field);
    const card = getComputedStyle(document.querySelector(".card"));
    const focus = getComputedStyle(field).outlineColor;
    return {
      primaryText: ratio(button.color, button.backgroundColor),
      fieldText: ratio(input.color, input.backgroundColor),
      boundary: ratio(input.borderTopColor, card.backgroundColor),
      focus: ratio(focus, card.backgroundColor),
    };
  });
  assert.ok(ratios.primaryText >= 4.5 && ratios.fieldText >= 4.5, JSON.stringify(ratios));
  assert.ok(ratios.boundary >= 3 && ratios.focus >= 3, JSON.stringify(ratios));
  console.log("Computed contrast", ratios);
}

test("before/after admin screenshots and accessible visual foundations", async t => {
  assert.ok(output && after, "Set FOUNDATIONS_SCREENSHOTS and FOUNDATIONS_AFTER_URL");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const [version, origin] of [["before", before], ["after", after]]) {
    if (!origin) continue;
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      try {
        const page = await context.newPage();
        const external = [];
        await fixture(page, origin, external);
        const screenshot = name => page.screenshot({ path: path.join(output, `${version}-${width}-${name}.png`), fullPage: true, animations: "disabled" });
        await page.goto(origin + "/admin/");
        const username = page.getByLabel("Username");
        const password = page.getByLabel("Password");
        await username.waitFor();
        await screenshot("sign-in");
        if (version === "after") {
          await withinPage(page);
          await page.keyboard.press("Tab");
          await visibleFocus(username);
          await contrast(page);
          await page.keyboard.press("Tab");
          await visibleFocus(password);
          await page.keyboard.press("Tab");
          await visibleFocus(page.getByRole("button", { name: "Sign in" }));
          assert.equal(await page.locator(".admin-brand img").evaluate(el => el.complete && el.naturalWidth > 0), true);
          assert.equal(await page.evaluate(() => document.fonts.size), 0, "No downloaded fonts");
        }
        await username.fill("fixture-admin");
        await password.fill("fixture-only");
        await page.getByRole("button", { name: "Sign in" }).click();
        await page.getByRole("region", { name: "Project overview" }).getByText("Total FAQs").waitFor();
        await screenshot("overview");
        if (version === "after") await withinPage(page);
        await page.getByRole("button", { name: "Manage FAQs" }).click();
        await page.getByText("Showing 2 of 2 FAQs").waitFor();
        if (version === "after") {
          await withinPage(page);
          const question = page.getByLabel("New FAQ question");
          assert.ok(await question.isVisible());
          const placeholderRatio = await question.evaluate(el => {
            const luminance = value => value.match(/[\d.]+/g).slice(0, 3).map(Number)
              .map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
              .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
            const colors = [getComputedStyle(el, "::placeholder").color, getComputedStyle(el).backgroundColor]
              .map(luminance).sort((a, b) => b - a);
            return (colors[0] + .05) / (colors[1] + .05);
          });
          assert.ok(placeholderRatio >= 4.5, "Visible FAQ placeholder contrast: " + placeholderRatio);
          console.log("Computed FAQ placeholder contrast", placeholderRatio);
          const search = page.getByRole("searchbox", { name: "Search questions and answers" });
          await search.focus();
          await search.press("Tab");
          await visibleFocus(page.getByLabel("Publication status"));
          await page.getByRole("button", { name: /^Edit(?: FAQ)?:/ }).first().click();
          await withinPage(page);
          await page.getByLabel("Question", { exact: true }).focus();
          await page.keyboard.press("Tab");
          await visibleFocus(page.getByLabel("Answer", { exact: true }));
          await page.getByRole("button", { name: "Cancel" }).click();
        }
        await screenshot("faqs");
        if (version === "after") {
          for (const section of ["Unanswered questions", "Integration", "Settings"]) {
            await page.getByRole("navigation", { name: "Project sections" }).getByRole("button", { name: section, exact: true }).click();
            if (section === "Settings") {
              await page.getByLabel("Accent color").waitFor();
              assert.equal(await page.getByLabel("Accent color").inputValue(), settings.accent);
            }
            await withinPage(page);
          }
          assert.deepEqual(external, [], "Candidate must not request external resources");
        }
      } finally {
        await context.close();
      }
    }
  }
});

test("fixture authentication feedback remains accessible and recovers", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await fixture(page, after, []);
  await page.goto(after + "/admin/");
  await page.getByLabel("Username").fill("fixture-admin");
  const password = page.getByLabel("Password");
  await password.fill("fixture-invalid");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("alert").filter({ hasText: "Login failed" }).waitFor();
  await password.fill("fixture-throttle");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("alert").filter({ hasText: "Too many attempts" }).waitFor();
  await password.fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Logout" }).waitFor();
  await page.evaluate(() => {
    const key = "intellifaq.adminSession";
    const session = JSON.parse(sessionStorage.getItem(key));
    session.expiresAt = Math.floor(Date.now() / 1000) + 2;
    sessionStorage.setItem(key, JSON.stringify(session));
  });
  await page.reload();
  const expiry = page.getByRole("alert").filter({ hasText: "session expired" });
  await expiry.waitFor();
  await page.waitForTimeout(5500);
  assert.ok(await expiry.isVisible());
  await page.getByRole("button", { name: "Dismiss message" }).click();
  assert.equal(await expiry.count(), 0);
  await page.getByText("Forgot credentials?").click();
  assert.ok(await page.getByRole("link", { name: "administrator recovery guide" }).isVisible());
});
