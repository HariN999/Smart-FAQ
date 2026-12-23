// Real dashboard and API, using the disposable CI database.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

test("admin throttles, recovers, expires and logs out", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:4173/admin/");
  const username = page.getByLabel("Username");
  const password = page.getByLabel("Password");
  const signIn = page.getByRole("button", { name: "Sign in" });
  await username.fill("ci");
  await password.fill("wrong");
  for (let i = 0; i < 5; i++) {
    await signIn.click();
    await page.getByRole("alert").filter({ hasText: "Login failed" }).waitFor();
  }
  await signIn.click();
  await page.getByRole("alert").filter({ hasText: "Too many attempts" }).waitFor();
  // The backend clock is covered separately with an injected clock.
  await page.waitForTimeout(61000);
  await username.fill("ci");
  await password.fill(process.env.WIDGET_TEST_PASSWORD);
  await signIn.click();
  await page.getByRole("button", { name: "Logout" }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("token")), null);
  assert.ok(await page.evaluate(() => sessionStorage.getItem("intellifaq.adminSession")));
  await page.reload();
  await page.getByRole("button", { name: "Logout" }).waitFor();
  await page.evaluate(() => {
    const key = "intellifaq.adminSession";
    const session = JSON.parse(sessionStorage.getItem(key));
    session.expiresAt = 1;
    sessionStorage.setItem(key, JSON.stringify(session));
  });
  await page.reload();
  await signIn.waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("intellifaq.adminSession")), null);
  await username.fill("ci");
  await password.fill(process.env.WIDGET_TEST_PASSWORD);
  await signIn.click();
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
  // Recovery guidance must survive the previous five-second dismissal timer.
  await page.waitForTimeout(5500);
  assert.ok(await expiry.isVisible());
  await page.getByRole("button", { name: "Dismiss message" }).click();
  assert.equal(await expiry.count(), 0);
  await username.fill("ci");
  await password.fill(process.env.WIDGET_TEST_PASSWORD);
  await signIn.click();
  await page.getByRole("button", { name: "Logout" }).click();
  await signIn.waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("intellifaq.adminSession")), null);
});
