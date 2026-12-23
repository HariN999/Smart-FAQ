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
  await page.getByRole("heading", { name: "Create your first website project" }).waitFor();
  await page.getByLabel("New project name").fill("Library");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  const projectId = await page.getByRole("button", { name: "Website project" }).getAttribute("data-project-id");
  assert.ok(projectId && projectId !== "default");
  await page.getByRole("button", { name: "Manage FAQs" }).click();
  const question = "When does the library open?";
  const answer = "The library opens at nine.";
  await page.getByLabel("New FAQ question").fill(question);
  await page.getByLabel("New FAQ answer").fill(answer);
  await page.getByRole("button", { name: /Add FAQ/ }).click();
  await page.getByRole("button", { name: /^Publish(?: FAQ)?:/ }).click();
  await page.getByRole("button", { name: "Get floating widget script" }).click();
  const snippet = page.locator("textarea[readonly]:visible");
  const floating = await snippet.inputValue();
  assert.ok(floating.includes(origin + "/widget/loader.js"));
  await page.getByRole("button", { name: "Inline embed", exact: true }).click();
  const inline = await snippet.inputValue();
  assert.ok(inline.includes(origin + "/widget/?project_id=" + projectId));

  // The root URL redirects to the administrator login experience (unauthenticated visitors
  // never see a standalone public search page). Public /ask and /widget/ stay project-scoped.
  const rootResponse = await page.request.get(origin + "/", { maxRedirects: 0 });
  assert.equal(rootResponse.status(), 302);
  assert.equal(rootResponse.headers()["location"], "/admin/");
  const indexResponse = await page.request.get(origin + "/index.html", { maxRedirects: 0 });
  assert.equal(indexResponse.status(), 302);
  assert.equal(indexResponse.headers()["location"], "/admin/");
  const anonContext = await browser.newContext();
  try {
    const anonPage = await anonContext.newPage();
    await anonPage.goto(origin + "/");
    assert.equal(new URL(anonPage.url()).pathname, "/admin/");
    await anonPage.getByRole("heading", { name: "Sign in to IntelliFAQ" }).waitFor();
  } finally {
    await anonContext.close();
  }
  const directAsk = await page.request.post(origin + "/ask", { data: { project_id: projectId, question } });
  assert.equal(directAsk.status(), 200);
  assert.equal((await directAsk.json()).answer, answer);

  const host = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<!doctype html><title>Independent site</title>" + floating + inline + '<iframe title="Blocked admin" src="' + origin + '/admin/"></iframe>');
  });
  await new Promise(resolve => host.listen(0, "127.0.0.1", resolve));
  t.after(() => host.close());
  const blockedFrame = page.waitForEvent("console", {
    predicate: message => message.text().includes("frame-ancestors") || message.text().includes("X-Frame-Options"),
  });
  await page.goto("http://127.0.0.1:" + host.address().port);
  await blockedFrame;
  const adminResponse = await page.request.get(origin + "/admin/");
  assert.equal(adminResponse.headers()["x-frame-options"], "DENY");
  assert.equal(adminResponse.headers()["content-security-policy"], "frame-ancestors 'none'");
  const widgetResponse = await page.request.get(origin + "/widget/");
  assert.equal(widgetResponse.headers()["content-security-policy"], "frame-ancestors http: https:");
  await page.getByRole("button", { name: "Open website FAQ" }).click();
  for (const title of ["Ask a question", "Website FAQ"]) {
    const frame = page.frameLocator('iframe[title="' + title + '"]');
    await frame.getByLabel("Your question").fill(question);
    await frame.getByRole("button", { name: "Send question" }).click();
    await frame.getByText(answer, { exact: false }).last().waitFor();
  }
});
