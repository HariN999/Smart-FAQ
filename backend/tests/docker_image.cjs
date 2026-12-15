const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { chromium } = require("playwright-core");

test("packaged dashboard publishes an answer for the visitor page and both embeds", async t => {
  const origin = "http://localhost:18080";
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(origin + "/admin/");
  await page.getByLabel("Username").fill("ci");
  await page.getByLabel("Password").fill(process.env.SMOKE_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Manage FAQs" }).click();
  const question = "When does the library open?";
  const answer = "The library opens at nine.";
  await page.getByLabel("New FAQ question").fill(question);
  await page.getByLabel("New FAQ answer").fill(answer);
  await page.getByRole("button", { name: /Add FAQ/ }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Get floating widget script" }).click();
  const snippet = page.locator("textarea[readonly]:visible");
  const floating = await snippet.inputValue();
  assert.ok(floating.includes(origin + "/widget/loader.js"));
  await page.getByLabel("Display").selectOption("inline");
  const inline = await snippet.inputValue();
  assert.ok(inline.includes(origin + "/widget/?project_id=default"));

  await page.goto(origin);
  await page.getByLabel("Question input").fill(question);
  await page.getByLabel("Submit question").click();
  await page.getByText(answer, { exact: true }).waitFor();

  const host = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<!doctype html><title>Independent site</title>" + floating + inline);
  });
  await new Promise(resolve => host.listen(0, "127.0.0.1", resolve));
  t.after(() => host.close());
  await page.goto("http://127.0.0.1:" + host.address().port);
  await page.getByRole("button", { name: "Open website FAQ" }).click();
  for (const title of ["Ask a question", "Website FAQ"]) {
    const frame = page.frameLocator('iframe[title="' + title + '"]');
    await frame.getByLabel("Your question").fill(question);
    await frame.getByRole("button", { name: "Send question" }).click();
    await frame.getByText(answer, { exact: false }).last().waitFor();
  }
});
