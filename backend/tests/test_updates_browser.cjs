// Deterministic fixture browser test for Software Updates, notification policy,
// version display, standalone widget URL, and localhost warning.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mkdir } = require("node:fs/promises");
const { chromium } = require("playwright-core");

const origin = process.env.FOUNDATIONS_AFTER_URL;
const screenshotsDir = process.env.UPDATES_SCREENSHOTS;

function payload(overrides = {}) {
  return {
    installed: {
      version: "1.0.0",
      display_version: "v1.0.0",
      build_type: "release",
      is_development: false,
      commit: null,
    },
    auto_check_enabled: true,
    check_interval_hours: 24,
    status: "up_to_date",
    update_available: false,
    classification: "none",
    show_banner: false,
    dismissed: false,
    dismissed_version: null,
    latest_stable: {
      version: "1.0.0",
      display_version: "v1.0.0",
      release_url: "https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0",
      published_at: "2026-12-26T00:00:00Z",
      severity: "normal",
    },
    available_version: null,
    important_release: null,
    update_instructions_url: "https://github.com/HariN999/IntelliFAQ/blob/main/docs/distribution-lifecycle.md#upgrade-and-rollback",
    last_checked_at: "2026-12-26T12:00:00Z",
    last_success_at: "2026-12-26T12:00:00Z",
    last_error: null,
    retry_after_until: null,
    from_cache: false,
    stale: false,
    checking: false,
    ...overrides,
  };
}

async function setupRoute(page, getState, publicWidgetOrigin = null, log = []) {
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/admin/login") {
      return route.fulfill({ json: { access_token: "fixture-token", expires_at: Math.floor(Date.now() / 1000) + 3600 } });
    }
    if (url.pathname === "/admin/projects") {
      return route.fulfill({
        json: [{ _id: "site-a", name: "Library", ...(publicWidgetOrigin ? { public_widget_origin: publicWidgetOrigin } : {}) }],
      });
    }
    if (url.pathname === "/admin/faqs") return route.fulfill({ json: [{ _id: "f1", question: "Hours?", answer: "9 to 5.", published: true }] });
    if (url.pathname === "/admin/unanswered-questions") return route.fulfill({ json: [] });
    if (url.pathname.endsWith("/widget-settings")) {
      return route.fulfill({ json: { title: "Help", accent: "#1a4d52", welcome: "Hi", suggestions: [] } });
    }
    if (url.pathname === "/admin/system/updates") {
      log.push({ method: req.method(), path: url.pathname });
      return route.fulfill({ json: getState() });
    }
    if (url.pathname === "/admin/system/updates/check") {
      log.push({ method: req.method(), path: url.pathname });
      return route.fulfill({ json: getState("check") });
    }
    if (url.pathname === "/admin/system/updates/preferences") {
      log.push({ method: req.method(), path: url.pathname, body: req.postDataJSON() });
      return route.fulfill({ json: getState("prefs", req.postDataJSON()) });
    }
    if (url.pathname === "/admin/system/updates/dismiss") {
      log.push({ method: req.method(), path: url.pathname, body: req.postDataJSON() });
      return route.fulfill({ json: getState("dismiss", req.postDataJSON()) });
    }
    return route.continue();
  });
}

test("update notification policy, settings, integration URL, localhost warning, and admin-only visibility", async t => {
  assert.ok(origin, "Set FOUNDATIONS_AFTER_URL to the built frontend URL");
  if (screenshotsDir) await mkdir(screenshotsDir, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["clipboard-read", "clipboard-write"], reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);

  let state = payload();
  const log = [];
  await setupRoute(page, (kind, body) => {
    if (kind === "dismiss") state = { ...state, dismissed: true, dismissed_version: body.version, show_banner: false };
    if (kind === "prefs") state = { ...state, auto_check_enabled: body.auto_check_enabled };
    return state;
  }, null, log);

  // Login screen MUST NOT call /admin/system/updates or show any update banner.
  await page.goto(origin + "/admin/");
  await page.getByRole("button", { name: "Sign in" }).waitFor();
  assert.equal(log.length, 0);
  assert.equal(await page.locator(".update-banner").count(), 0);

  // Sign in -> up to date: version in sidebar, NO banner.
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".adm-version").getByText("v1.0.0").waitFor();
  assert.equal(await page.locator(".update-banner").count(), 0);

  const nav = page.getByRole("navigation", { name: "Project sections" });
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("region", { name: "Software updates" }).getByText("Up to date").waitFor();
  if (screenshotsDir) await page.screenshot({ path: path.join(screenshotsDir, "settings-up-to-date-light.png") });

  // Toggle auto-check preference and trigger manual check.
  const autoToggle = page.getByLabel(/Automatically check for stable releases/);
  await autoToggle.click();
  await page.getByText("Automatic update checks disabled.").waitFor();
  assert.equal(await autoToggle.isChecked(), false);
  assert.equal(log.find(c => c.path === "/admin/system/updates/preferences").body.auto_check_enabled, false);
  await page.getByRole("button", { name: "Check for updates" }).click();
  await page.getByText("IntelliFAQ is up to date.").waitFor();

  // Integration page: copyable standalone URL + localhost warning.
  await nav.getByRole("button", { name: "Integration", exact: true }).click();
  const standaloneInput = page.getByLabel("Standalone widget URL");
  const standaloneValue = await standaloneInput.inputValue();
  assert.ok(standaloneValue.endsWith("/widget/?project_id=site-a"), standaloneValue);
  await page.getByRole("button", { name: "Copy URL" }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), standaloneValue);
  await page.getByText("Local address detected.").waitFor();
  if (screenshotsDir) await page.screenshot({ path: path.join(screenshotsDir, "integration-localhost-warning.png") });

  // Routine patch release -> NO banner, visible in Settings only.
  state = payload({
    status: "update_available",
    update_available: true,
    classification: "patch",
    show_banner: false,
    available_version: "1.0.1",
    latest_stable: { version: "1.0.1", display_version: "v1.0.1", release_url: "https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.1", published_at: "2026-12-26T00:00:00Z", severity: "normal" },
  });
  await page.reload();
  await page.locator(".adm-version").waitFor();
  assert.equal(await page.locator(".update-banner").count(), 0);
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("region", { name: "Software updates" }).getByText("Patch available").waitFor();

  // Minor release -> compact dismissible banner; dismissing hides it.
  state = payload({
    status: "update_available",
    update_available: true,
    classification: "minor",
    show_banner: true,
    available_version: "1.1.0",
    latest_stable: { version: "1.1.0", display_version: "v1.1.0", release_url: "https://github.com/HariN999/IntelliFAQ/releases/tag/v1.1.0", published_at: "2026-12-26T00:00:00Z", severity: "normal" },
  });
  await page.reload();
  await page.locator(".update-banner").getByText("Update available: v1.1.0").waitFor();
  if (screenshotsDir) await page.screenshot({ path: path.join(screenshotsDir, "banner-minor-light.png") });
  await page.locator(".update-banner").getByRole("button", { name: "Dismiss" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".update-banner").length === 0);
  assert.equal(log.filter(c => c.path === "/admin/system/updates/dismiss").at(-1).body.version, "1.1.0");

  // Major release -> warning banner advising compatibility/migration review.
  state = payload({
    status: "update_available",
    update_available: true,
    classification: "major",
    show_banner: true,
    available_version: "2.0.0",
    latest_stable: { version: "2.0.0", display_version: "v2.0.0", release_url: "https://github.com/HariN999/IntelliFAQ/releases/tag/v2.0.0", published_at: "2026-12-26T00:00:00Z", severity: "normal" },
  });
  await page.reload();
  await page.locator(".update-banner").getByText("Major update available: v2.0.0").waitFor();
  await page.locator(".update-banner").getByText("Review compatibility and migration instructions before updating.").waitFor();
  if (screenshotsDir) await page.screenshot({ path: path.join(screenshotsDir, "banner-major-light.png") });

  // Security fix included before a later routine patch -> prominent security banner (dark mode screenshot + 320px fit).
  state = payload({
    status: "update_available",
    update_available: true,
    classification: "security",
    show_banner: true,
    available_version: "1.0.2",
    latest_stable: { version: "1.0.2", display_version: "v1.0.2", release_url: "https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.2", published_at: "2026-12-26T00:00:00Z", severity: "normal" },
    important_release: { version: "1.0.1", display_version: "v1.0.1", release_url: "https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.1", published_at: "2026-12-25T00:00:00Z", severity: "security" },
  });
  await page.reload();
  await page.locator(".update-banner.is-security").getByText("Security update available: v1.0.1").waitFor();
  await page.locator(".update-banner.is-security").getByText(/Latest stable release is v1\.0\.2/).waitFor();
  await page.getByRole("button", { name: "Dark theme" }).click();
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  if (screenshotsDir) await page.screenshot({ path: path.join(screenshotsDir, "banner-security-dark.png") });
  await page.setViewportSize({ width: 320, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "320px overflow");

  // Offline / development build state
  state = payload({
    installed: { version: "0.0.0-dev", display_version: "0.0.0-dev (abc1234)", build_type: "development", is_development: true, commit: "abc1234" },
    status: "offline",
    last_error: "Could not reach GitHub Releases. IntelliFAQ continues operating offline.",
    latest_stable: null,
    last_success_at: null,
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.reload();
  assert.equal(await page.locator(".update-banner").count(), 0);
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("region", { name: "Software updates" }).getByText("Development build").waitFor();
  await page.getByRole("region", { name: "Software updates" }).getByText("Offline", { exact: true }).waitFor();

  // Installed RC with no published stable release -> "No stable release" (never "Up to date").
  const rcInstalled = { version: "1.0.0-rc.1", display_version: "v1.0.0-rc.1", build_type: "prerelease", is_development: true, is_prerelease: true, commit: "abc1234" };
  state = payload({
    installed: rcInstalled,
    status: "no_stable_release",
    latest_stable: null,
  });
  await page.reload();
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  const updatesRegion = page.getByRole("region", { name: "Software updates" });
  await updatesRegion.locator(".settings-version-cell").getByText("Release candidate", { exact: true }).waitFor();
  await updatesRegion.locator(".settings-updates-detail").getByText(
    "No official stable release has been published yet. You are running a release candidate.",
    { exact: true },
  ).waitFor();
  await updatesRegion.getByText("No stable release", { exact: true }).waitFor();
  await updatesRegion.getByText("None published", { exact: true }).waitFor();
  assert.equal(await updatesRegion.getByText("Up to date", { exact: true }).count(), 0);
  await updatesRegion.getByRole("button", { name: "Check for updates" }).click();
  await updatesRegion.getByRole("status").getByText("No official stable release has been published yet.", { exact: true }).waitFor();

  // Defensive: up_to_date without latest_stable -> "Status unknown" (never "Up to date").
  state = payload({ installed: rcInstalled, status: "up_to_date", latest_stable: null });
  await page.reload();
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await updatesRegion.getByText("Status unknown", { exact: true }).waitFor();
  assert.equal(await updatesRegion.getByText("Up to date", { exact: true }).count(), 0);

  // Rate limited state.
  state = payload({ installed: rcInstalled, status: "rate_limited", last_error: "GitHub rate limit reached.", latest_stable: null, last_success_at: null });
  await page.reload();
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await updatesRegion.getByText("Rate limited", { exact: true }).waitFor();

  // API error state.
  state = payload({ installed: rcInstalled, status: "error", last_error: "Could not check GitHub Releases right now.", latest_stable: null, last_success_at: null });
  await page.reload();
  await nav.getByRole("button", { name: "Settings", exact: true }).click();
  await updatesRegion.getByText("Check failed", { exact: true }).waitFor();
});

test("Integration hides localhost warning when configured with public HTTPS origin", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  await setupRoute(page, () => payload(), "https://faq.example.org");
  await page.goto(origin + "/admin/");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("button", { name: "Integration", exact: true }).click();
  assert.equal(await page.getByLabel("Standalone widget URL").inputValue(), "https://faq.example.org/widget/?project_id=site-a");
  assert.equal(await page.locator(".local-origin-warning").count(), 0);
});
