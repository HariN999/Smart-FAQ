const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

async function main() {
  const origin = "http://localhost:" + process.env.SMARTFAQ_PORT;
  const question = "When does the library open?";
  const answer = "The library opens at ten.";
  const title = "Independent library help";
  const browser = await chromium.launch({ channel: "chrome" });
  let server;
  try {
    const page = await browser.newPage();
    await page.goto(origin + "/admin/");
    await page.getByLabel("Username").fill("admin");
    await page.getByLabel("Password").fill(process.env.TEST_ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    // A packaged installation may already have the default website project.
    // Follow the dedicated creation action in that case; an empty list has the form open.
    const newProject = page.getByRole("button", { name: "New project", exact: true });
    await newProject.or(page.getByRole("heading", { name: "Create your first website project" })).waitFor();
    if (await newProject.isVisible()) await newProject.click();
    await page.getByLabel("New project name").fill("Independent library");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("heading", { name: "Independent library", exact: true }).waitFor();
    const id = await page.getByLabel("Website project").inputValue();
    assert.notEqual(id, "default");
    const section = name => page.getByRole("navigation", { name: "Project sections" })
      .getByRole("button", { name, exact: true }).click();
    await section("FAQs");
    await page.getByLabel("New FAQ question").fill(question);
    await page.getByLabel("New FAQ answer").fill("The library opens at nine.");
    await page.getByRole("button", { name: /Add FAQ/ }).click();
    const row = page.locator(".faq-item").filter({ hasText: question });
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page.locator(".faq-editor:visible");
    await editor.getByLabel("Answer", { exact: true }).fill(answer);
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await row.getByText(answer, { exact: true }).waitFor();
    await row.getByRole("button", { name: "Publish", exact: true }).click();
    await row.getByRole("button", { name: "Unpublish", exact: true }).click();
    await row.getByRole("button", { name: "Publish", exact: true }).waitFor();
    const ask = async query => {
      const response = await page.request.post(origin + "/ask", { data: { project_id: id, question: query } });
      assert.equal(response.status(), 200);
      return (await response.json()).answer;
    };
    assert.match(await ask(question), /couldn't find a confident answer/i);
    assert.match(await ask("Are lunar telescopes available?"), /couldn't find a confident answer/i);
    await row.getByRole("button", { name: "Publish", exact: true }).click();
    await row.getByRole("button", { name: "Unpublish", exact: true }).waitFor();
    assert.equal(await ask(question), answer);
    await section("Unanswered questions");
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    const group = page.locator(".inbox-item").filter({ hasText: question });
    await group.getByRole("button", { name: "Link existing FAQ" }).click();
    await group.getByLabel("Existing FAQ").selectOption({ label: question });
    await group.getByRole("button", { name: "Link FAQ", exact: true }).click();
    await group.waitFor({ state: "detached" });
    await page.locator(".inbox-item").filter({ hasText: "Are lunar telescopes available?" }).waitFor();
    await section("Settings");
    await page.getByLabel("Widget title").fill(title);
    await page.getByLabel("Welcome message").fill("Welcome to the library.");
    await page.getByLabel("Suggested questions (one per line)").fill(question);
    await page.getByRole("button", { name: "Save settings" }).click();
    await page.waitForFunction(async ({ origin, id, title }) => {
      const response = await fetch(origin + "/projects/" + id + "/widget-settings");
      return response.ok && (await response.json()).title === title;
    }, { origin, id, title });
    await section("Integration");
    const snippet = page.locator("textarea[readonly]:visible");
    const floating = await snippet.inputValue();
    await page.getByLabel("Display").selectOption("inline");
    const inline = await snippet.inputValue();
    assert.ok(floating.includes(id) && inline.includes(id));
    server = createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><title>Independent library</title>" + inline + floating);
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    await page.goto("http://127.0.0.1:" + server.address().port);
    const verify = async frame => {
      await frame.getByText("Welcome to the library.", { exact: false }).last().waitFor();
      await frame.getByRole("button", { name: question, exact: true }).click();
      await frame.getByText(answer, { exact: false }).last().waitFor();
    };
    await verify(page.frameLocator('iframe[title="Website FAQ"]'));
    await page.getByRole("button", { name: "Open website FAQ" }).click();
    await verify(page.frameLocator('iframe[title="Ask a question"]'));
    fs.writeFileSync(process.env.TEST_FIXTURE, JSON.stringify({ id, question, answer, title }));
    console.log("Dashboard project, draft/edit/publication, fallback/inbox link, settings and both independent widgets verified.");
  } finally {
    await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
