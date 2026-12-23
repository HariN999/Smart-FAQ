// The distribution rehearsal owns these two host servers and the app/DB lifecycle.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");

const origin = process.env.TEST_SERVICE_ORIGIN;
const dir = process.env.TEST_HOST_DIRECTORY;
const mode = process.argv[2];
const fallback = "Sorry, I couldn't find a confident answer. Try rephrasing your question.";
const library = { question: "When does the library open?", answer: "At nine on weekdays." };
const telescope = { question: "How do I focus the telescope?", answer: "Turn the silver focus knob." };
const wifi = { question: "Where is the Wi-Fi password?", answer: "On the blue card at reception." };
const tripod = { question: "Where can I collect a tripod?", answer: "At the west equipment desk." };
const changed = { ...library, answer: "At eleven on weekdays." };
const refocused = { ...telescope, answer: "Turn the black focus wheel." };
const settings = [
  { title: "Library desk", accent: "#1a4d52", welcome: "Welcome to the library.", suggestions: [library.question] },
  { title: "Observatory", accent: "#1d4ed8", welcome: "Welcome to the observatory.", suggestions: [telescope.question] },
];
const revised = { title: "Library support", accent: "#9a3412", welcome: "Ask the librarian.", suggestions: [wifi.question] };
const revisedInline = { title: "Observatory desk", accent: "#275741", welcome: "Ask the astronomer.", suggestions: [tripod.question] };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const hosts = JSON.parse(process.env.TEST_HOST_ORIGINS);
    assert.equal(new Set([origin, ...hosts]).size, 3);
    const pages = await Promise.all(hosts.map(() => browser.newPage()));
    for (const page of pages) page.setDefaultTimeout(10000);
    if (mode === "offline") {
      await assert.rejects(fetch(origin + "/healthz"));
      for (const [i, page] of pages.entries()) {
        await page.goto(hosts[i]);
        await page.getByRole("link", { name: "Host information" }).click();
        assert.equal(new URL(page.url()).hash, "#information");
      }
      console.log("Both independent hosts remained usable with the service stopped.");
      return;
    }

    let token;
    async function request(route, method = "GET", body) {
      const headers = { "Content-Type": "application/json" };
      if (token && route.startsWith("/admin/")) headers.Authorization = "Bearer " + token;
      const res = await fetch(origin + route, { method, headers, body: JSON.stringify(body) });
      assert.ok(res.ok, method + " " + route + " returned " + res.status);
      return res.json();
    }
    token = (await request("/admin/login", "POST", { username: "admin", password: process.env.TEST_ADMIN_PASSWORD })).access_token;
    const { buildEmbedSnippet } = await import("../../frontend/intellifaq-frontend/src/api/snippets.js");
    const snippet = (id, i) => buildEmbedSnippet({ widgetOrigin: origin, projectId: id, mode: i ? "inline" : "floating" });
    const faqs = id => request("/admin/faqs?project_id=" + id);
    const inbox = id => request("/admin/unanswered-questions?project_id=" + id);
    async function draft(id, content) {
      await request("/admin/faqs?project_id=" + id, "POST", content);
      const faq = (await faqs(id)).find(row => row.question === content.question);
      assert.equal(faq.published, false);
      return faq._id;
    }
    const publish = (id, faq, published) => request("/admin/faqs/" + faq + "/publication?project_id=" + id, "PATCH", { published });
    const save = (id, appearance) => request("/admin/projects/" + id + "/widget-settings", "PUT", appearance);
    const publicAsk = (id, question) => request("/ask", "POST", { project_id: id, question });
    const file = i => path.join(dir, String(i), "index.html");
    const record = path.join(dir, "expected.json");
    const frames = pages.map(page => page.frameLocator("iframe"));
    async function load(i, expected) {
      const page = pages[i];
      await page.goto(hosts[i]);
      if (i === 0) {
        await page.getByRole("button", { name: "Open website FAQ" }).click();
        await page.getByRole("dialog", { name: expected.title }).waitFor();
      } else await frames[i].getByRole("heading", { name: expected.title }).waitFor();
      await frames[i].getByText(expected.welcome, { exact: false }).last().waitFor();
      assert.equal(await frames[i].locator("html").evaluate(el => el.style.getPropertyValue("--faq-accent")), expected.accent);
      assert.deepEqual(await frames[i].locator("#suggestions button").allTextContents(), expected.suggestions);
    }
    async function ask(i, question, answer) {
      const input = frames[i].getByLabel("Your question");
      await input.fill(question);
      const response = pages[i].waitForResponse(res => res.url() === origin + "/ask" && res.request().method() === "POST");
      await input.press("Enter");
      const res = await response;
      assert.equal(res.status(), 200);
      assert.equal((await res.json()).answer, answer);
      await frames[i].getByText(answer, { exact: false }).last().waitFor();
    }
    if (mode === "setup") {
      const ids = [];
      const snippets = [];
      const hashes = [];
      const faqIds = [];
      for (const [i, content] of [library, telescope].entries()) {
        const id = (await request("/admin/projects", "POST", { name: settings[i].title }))._id;
        ids.push(id);
        faqIds.push(await draft(id, content));
        assert.equal((await publicAsk(id, content.question)).answer, fallback);
        await publish(id, faqIds[i], true);
        await save(id, settings[i]);
        snippets.push(snippet(id, i));
        const html = '<!doctype html><title>Independent host</title><a href="#information">Host information</a><main id="information">Contact the desk</main>' + snippets[i];
        await fs.writeFile(file(i), html, { flag: "wx" });
        hashes.push(hash(html));
        await load(i, settings[i]);
      }
      await ask(0, "What time does the library open?", library.answer);
      await ask(1, "How can I focus my telescope?", telescope.answer);
      await ask(0, telescope.question, fallback);
      await ask(1, library.question, fallback);
      await ask(0, "Can I order a pizza?", fallback);
      async function updateProject(i, edited, additional, appearance) {
        const id = ids[i];
        await request("/admin/faqs/" + faqIds[i] + "?project_id=" + id, "PUT", edited);
        await ask(i, edited.question, edited.answer);
        const newId = await draft(id, additional);
        await publish(id, newId, true);
        await ask(i, additional.question, additional.answer);
        await publish(id, faqIds[i], false);
        await ask(i, edited.question, fallback);
        await save(id, appearance);
        await load(i, appearance);
      }
      await updateProject(0, changed, wifi, revised);
      await load(1, settings[1]);
      await ask(1, telescope.question, telescope.answer);
      await updateProject(1, refocused, tripod, revisedInline);
      const groups = await Promise.all(ids.map(inbox));
      assert.deepEqual(groups[0].map(g => g.question).sort(), [library.question, telescope.question, "Can I order a pizza?"].sort());
      assert.deepEqual(groups[1].map(g => g.question).sort(), [library.question, telescope.question].sort());
      assert.ok(groups[0].every(g => !groups[1].some(other => other.id === g.id)));
      // Interact with the actual dashboard's preview before comparing inbox state.
      const admin = await browser.newPage();
      let previewRequests = 0;
      admin.on("request", req => { if (req.url() === origin + "/ask") previewRequests++; });
      await admin.goto(origin + "/admin/");
      await admin.getByLabel("Username").fill("admin");
      await admin.getByLabel("Password").fill(process.env.TEST_ADMIN_PASSWORD);
      await admin.getByRole("button", { name: "Sign in" }).click();
      const project = admin.getByRole("button", { name: "Website project" });
      await project.click();
      await admin.getByRole("listbox").locator('[data-value="' + ids[0] + '"]').click();
      await admin.getByRole("navigation", { name: "Project sections" }).getByRole("button", { name: "Integration", exact: true }).click();
      await admin.getByRole("button", { name: "Inline embed", exact: true }).click();
      await admin.getByLabel("Widget title").fill("Preview only");
      const preview = admin.frameLocator('iframe[title="Inline widget preview"]');
      await preview.getByRole("heading", { name: "Preview only" }).waitFor();
      assert.ok(await preview.getByLabel("Your question").isDisabled());
      assert.ok(await preview.getByRole("button", { name: wifi.question }).isDisabled());
      assert.equal(previewRequests, 0);
      await admin.getByRole("button", { name: "Reset", exact: true }).click();
      await admin.getByRole("button", { name: "Floating button", exact: true }).click();
      assert.equal(await admin.locator("textarea[readonly]:visible").inputValue(), snippets[0]);
      await project.click();
      await admin.getByRole("listbox").locator('[data-value="' + ids[1] + '"]').click();
      await admin.getByRole("button", { name: "Integration", exact: true }).click();
      await admin.getByRole("button", { name: "Inline embed" }).click();
      assert.equal(await admin.locator("textarea[readonly]:visible").inputValue(), snippets[1]);
      if (process.env.WIDGET_SCREENSHOTS) {
        await fs.mkdir(process.env.WIDGET_SCREENSHOTS, { recursive: true });
        await admin.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, "live-integration.png") });
      }
      assert.deepEqual(await Promise.all(ids.map(inbox)), groups);
      await fs.writeFile(record, JSON.stringify({ ids, snippets, hashes, groups, rows: await Promise.all(ids.map(faqs)) }));
    } else assert.equal(mode, "recovered");

    const expected = JSON.parse(await fs.readFile(record));
    for (const [i, id] of expected.ids.entries()) {
      assert.equal(snippet(id, i), expected.snippets[i]);
      assert.equal(hash(await fs.readFile(file(i))), expected.hashes[i]);
      assert.equal(hash(await (await fetch(hosts[i])).text()), expected.hashes[i]);
      assert.deepEqual(await inbox(id), expected.groups[i]);
      assert.deepEqual(await faqs(id), expected.rows[i]);
    }
    await load(0, revised);
    await load(1, revisedInline);
    await ask(0, wifi.question, wifi.answer);
    await ask(1, tripod.question, tripod.answer);
    if (process.env.WIDGET_SCREENSHOTS) {
      for (const [i, page] of pages.entries()) {
        await page.screenshot({ path: path.join(process.env.WIDGET_SCREENSHOTS, "live-" + ["floating", "inline"][i] + ".png") });
      }
    }
    console.log(mode, JSON.stringify({ ids: expected.ids, snippets: expected.snippets, sha256: expected.hashes }));
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
