const assert = require("node:assert/strict");
const https = require("node:https");
const fs = require("node:fs");
const path = require("node:path");

exports.verify = async function ({ browser, admin, origin, project, htmlUrl, dir }) {
  const react = await admin("POST", "/admin/projects", { name: "Research library" });
  const id = react._id;
  const settings = (title, accent, welcome, suggestions) => ({ title, accent, welcome, suggestions });
  await admin("PUT", "/admin/projects/" + project + "/widget-settings",
    settings("HTML help", "#225566", "Welcome HTML", ["What are the opening hours?"]));
  await admin("PUT", "/admin/projects/" + id + "/widget-settings",
    settings("React help", "#778899", "Welcome React", ["What are the opening hours?"]));
  const q = "What are the opening hours?";
  const htmlFaqs = await admin("GET", "/admin/faqs?project_id=" + project);
  await admin("PUT", "/admin/faqs/" + htmlFaqs[0]._id + "?project_id=" + project,
    { question: q, answer: "HTML library answer." });
  await admin("POST", "/admin/faqs?project_id=" + id, { question: q, answer: "React library answer." });
  let faqs = await admin("GET", "/admin/faqs?project_id=" + id);
  await admin("PATCH", "/admin/faqs/" + faqs[0]._id + "/publication?project_id=" + id, { published: true });
  await admin("POST", "/admin/faqs?project_id=" + id,
    { question: "Private collection vault code", answer: "Unpublished secret answer" });

  const base = process.env.REACT_FIXTURE_DIR;
  const server = https.createServer({ key: fs.readFileSync(path.join(dir, "site.key")),
    cert: fs.readFileSync(path.join(dir, "site.crt")) }, (req, res) => {
    const pathname = new URL(req.url, "https://react.localhost").pathname;
    const file = path.resolve(base, "." + (pathname === "/" ? "/index.html" : pathname));
    if (!file.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end(); return;
    }
    const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[path.extname(file)];
    res.writeHead(200, { "Content-Type": type || "application/octet-stream",
      "Content-Security-Policy": "default-src 'self'; script-src 'self' " + origin +
        "; style-src 'self' 'unsafe-inline' " + origin + "; frame-src " + origin +
        "; connect-src 'self' " + origin + "; object-src 'none'; base-uri 'none'" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const reactUrl = "https://react.localhost:" + server.address().port + "/?faqOrigin=" +
      encodeURIComponent(origin) + "&project=" + encodeURIComponent(id);
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(15000);
      await page.goto(htmlUrl);
      let frame = page.frameLocator('iframe[title="Library FAQ"]');
      await frame.getByText("Welcome HTML").waitFor();
      await frame.getByRole("heading", { name: "HTML help" }).waitFor();
      await frame.getByRole("button", { name: q }).waitFor();
      assert.equal(await frame.locator("html").evaluate(el => el.style.getPropertyValue("--faq-accent")), "#225566");
      await frame.getByLabel("Your question").fill(q);
      await frame.getByLabel("Your question").press("Enter");
      await frame.getByText("HTML library answer.").waitFor();
      await page.goto(reactUrl);
      frame = page.frameLocator('iframe[title="Research FAQ"]');
      await frame.getByText("Welcome React").waitFor();
      await frame.getByRole("button", { name: q }).waitFor();
      const accent = await frame.locator("html").evaluate(el => el.style.getPropertyValue("--faq-accent"));
      assert.equal(accent, "#778899");
      await frame.getByLabel("Your question").fill(q);
      await frame.getByLabel("Your question").press("Enter");
      await frame.getByText("React library answer.").waitFor();
      assert.equal(await frame.getByText("HTML library answer.").count(), 0);
      const open = page.getByRole("button", { name: "Open website FAQ" });
      await open.press("Enter");
      const floating = page.frameLocator('iframe[title="Ask a question"]');
      await floating.getByText("Welcome React").waitFor();
      await page.getByRole("dialog", { name: "React help" }).waitFor();
      if (process.env.STAGING_SCREENSHOTS) {
        fs.mkdirSync(process.env.STAGING_SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.STAGING_SCREENSHOTS, "react-" + width + ".png") });
      }
      await page.getByRole("button", { name: "Home", exact: true }).click();
      assert.equal(await page.locator("#intellifaq-launcher").count(), 0);
      assert.equal(await page.locator("iframe").count(), 0);
      await page.getByRole("button", { name: "Help", exact: true }).click();
      await open.waitFor();
      await page.getByRole("button", { name: "Refresh view" }).click();
      await open.waitFor();
      assert.equal(await page.locator("#intellifaq-launcher").count(), 1);
      await frame.getByLabel("Your question").fill("Private collection vault code");
      await frame.getByLabel("Your question").press("Enter");
      await frame.getByText(/couldn't find a confident answer/i).waitFor();
      assert.equal(await frame.getByText("Unpublished secret answer").count(), 0);
      const blocked = await page.evaluate(async url => {
        try { await fetch(url + "/admin/projects"); return false; } catch { return true; }
      }, origin);
      assert.equal(blocked, true);
      await page.close();
    }
    const htmlInbox = await admin("GET", "/admin/unanswered-questions?project_id=" + project);
    const reactInbox = await admin("GET", "/admin/unanswered-questions?project_id=" + id);
    assert.ok(reactInbox.some(x => x.question === "Private collection vault code"));
    assert.ok(!htmlInbox.some(x => x.question === "Private collection vault code"));
    await require("./test_publication_browser.cjs").verifyWorkflow({ browser, admin, origin, project, id, htmlUrl, reactUrl });
    console.log("React and HTML HTTPS isolation, lifecycle and inbox checks passed.");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
};
