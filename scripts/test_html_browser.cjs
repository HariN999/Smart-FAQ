const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const https = require("node:https");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const dir = process.env.STAGING_TEST_PRIVATE;
  const origin = "https://faq.localhost:" + process.env.STAGING_TEST_PORT;
  const project = process.env.STAGING_TEST_PROJECT;
  const fixture = path.join(__dirname, "../examples/independent-html");
  const files = { "/": ["index.html", "text/html"], "/site.css": ["site.css", "text/css"],
    "/site.js": ["site.js", "text/javascript"] };
  const html = fs.readFileSync(path.join(fixture, "index.html"), "utf8")
    .replaceAll("__FAQ_ORIGIN__", origin).replaceAll("__PROJECT__", project);
  const server = https.createServer({ key: fs.readFileSync(path.join(dir, "site.key")),
    cert: fs.readFileSync(path.join(dir, "site.crt")) }, (req, res) => {
    const file = files[req.url];
    if (!file) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Type": file[1], "Content-Security-Policy":
      "default-src 'self'; script-src 'self' " + origin + "; style-src 'self' 'unsafe-inline' " + origin +
      "; frame-src " + origin + "; connect-src 'self' " + origin + "; object-src 'none'; base-uri 'none'" });
    res.end(req.url === "/" ? html : fs.readFileSync(path.join(fixture, file[0])));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  function admin(method, route, data) {
    return new Promise((resolve, reject) => {
      const body = data && JSON.stringify(data);
      const req = https.request({ hostname: "127.0.0.1", servername: "admin.faq.localhost",
        port: process.env.STAGING_TEST_PORT, path: route, method,
        ca: fs.readFileSync(path.join(dir, "server-ca.crt")),
        cert: fs.readFileSync(path.join(dir, "admin.crt")), key: fs.readFileSync(path.join(dir, "admin.key")),
        headers: { Host: "admin.faq.localhost:" + process.env.STAGING_TEST_PORT,
          Authorization: "Bearer " + process.env.STAGING_TEST_TOKEN,
          "Content-Type": "application/json" } }, res => {
        let text = ""; res.on("data", chunk => text += chunk);
        res.on("end", () => [200, 201].includes(res.statusCode) ? resolve(JSON.parse(text)) : reject(Error("Admin HTTP " + res.statusCode)));
      });
      req.on("error", reject); req.end(body);
    });
  }
  try {
    browser = await chromium.launch({ channel: "chrome", env: process.env });
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(15000);
      await page.goto("https://independent.localhost:" + server.address().port + "/");
      const inline = page.frameLocator('iframe[title="Library FAQ"]');
      await inline.getByLabel("Your question").fill("What are the opening hours?");
      await inline.getByLabel("Your question").press("Enter");
      await inline.getByText("We open at nine.").waitFor();
      const open = page.getByRole("button", { name: "Open website FAQ" });
      await open.focus(); await open.press("Enter");
      const floating = page.frameLocator('iframe[title="Ask a question"]');
      await floating.getByLabel("Your question").fill("What are the opening hours?");
      await floating.getByLabel("Your question").press("Enter");
      await floating.getByText("We open at nine.").waitFor();
      if (process.env.STAGING_SCREENSHOTS) {
        fs.mkdirSync(process.env.STAGING_SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.STAGING_SCREENSHOTS, "html-" + width + ".png") });
      }
      await floating.getByLabel("Your question").press("Escape");
      await open.waitFor();
      const blocked = await page.evaluate(async origin => {
        try { await fetch(origin + "/admin/projects"); return false; } catch { return true; }
      }, origin);
      assert.equal(blocked, true);
      if (width === 390) {
        const query = "?project_id=" + project;
        const faqs = await admin("GET", "/admin/faqs" + query);
        await admin("PUT", "/admin/faqs/" + faqs[0]._id + query,
          { question: "What are the opening hours?", answer: "We now open at ten." });
        await page.reload();
        await inline.getByLabel("Your question").fill("What are the opening hours?");
        await inline.getByLabel("Your question").press("Enter");
        await inline.getByText("We now open at ten.").waitFor();
      }
      await page.close();
    }
    if (process.env.REACT_FIXTURE_DIR) {
      await require("./test_react_browser.cjs").verify({ browser, admin, origin, project, dir,
        htmlUrl: "https://independent.localhost:" + server.address().port + "/" });
    }
    console.log("Independent HTML HTTPS browser checks passed at desktop and mobile widths.");
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
