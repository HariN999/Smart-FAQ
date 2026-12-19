const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

exports.verifyWorkflow = async function ({ browser, admin, origin, project, id, htmlUrl, reactUrl }) {
  const question = "Can visitors borrow lunar telescopes?";
  const answerHtml = "The HTML library lends telescopes on Fridays.";
  const answerReact = "The research library lends telescopes on Mondays.";
  const groups = pid => admin("GET", "/admin/unanswered-questions?project_id=" + pid);
  const review = (pid, group, decision) =>
    admin("POST", "/admin/unanswered-questions/" + group.id + "/review?project_id=" + pid, decision);
  const faqs = pid => admin("GET", "/admin/faqs?project_id=" + pid);
  const submit = async (frame, text, expected) => {
    await frame.getByLabel("Your question").fill(text);
    await frame.getByLabel("Your question").press("Enter");
    await frame.getByText(expected).waitFor();
  };
  const fallback = /couldn't find a confident answer/i;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  try {
    await page.goto(htmlUrl);
    let frame = page.frameLocator('iframe[title="Library FAQ"]');
    await submit(frame, question, fallback);
    await page.getByRole("button", { name: "Open website FAQ" }).click();
    let floating = page.frameLocator('iframe[title="Ask a question"]');
    await submit(floating, question, fallback);
    await page.goto(reactUrl);
    frame = page.frameLocator('iframe[title="Research FAQ"]');
    await page.route("**/ask", route => route.abort(), { times: 1 });
    await submit(frame, question, /Could not reach the FAQ service/);
    await submit(frame, question, fallback);
    await page.reload();
    await submit(frame, question, fallback);
    const htmlGroup = (await groups(project)).find(g => g.question === question);
    const reactGroup = (await groups(id)).find(g => g.question === question);
    assert.equal(htmlGroup.count, 2);
    assert.equal(reactGroup.count, 2);
    assert.notEqual(htmlGroup.id, reactGroup.id);

    await review(project, htmlGroup, { action: "draft", question, answer: answerHtml });
    let draft = (await faqs(project)).find(f => f.question === question);
    assert.equal(draft.published, false);
    // The same question still falls back while the draft is unpublished.
    await page.goto(htmlUrl);
    frame = page.frameLocator('iframe[title="Library FAQ"]');
    await submit(frame, question, fallback);
    await admin("PUT", "/admin/faqs/" + draft._id + "?project_id=" + project,
      { question, answer: answerHtml + " Bring a library card." });
    await admin("PATCH", "/admin/faqs/" + draft._id + "/publication?project_id=" + project, { published: true });
    await page.reload();
    await submit(frame, question, answerHtml + " Bring a library card.");
    await page.goto(reactUrl);
    frame = page.frameLocator('iframe[title="Research FAQ"]');
    await submit(frame, question, fallback);
    // Review the latest group after the additional submissions.
    const current = (await groups(id)).find(g => g.question === question);
    await review(id, current, { action: "draft", question, answer: answerReact });
    draft = (await faqs(id)).find(f => f.question === question);
    assert.equal(draft.published, false);
    await admin("PATCH", "/admin/faqs/" + draft._id + "/publication?project_id=" + id, { published: true });
    await page.reload();
    await page.getByRole("button", { name: "Open website FAQ" }).click();
    floating = page.frameLocator('iframe[title="Ask a question"]');
    await submit(floating, question, answerReact);
    assert.equal(await floating.getByText(answerHtml).count(), 0);

    // Create separate fallback groups for link and dismissal.
    const linkQ = "Is bicycle parking available?";
    const dismissQ = "Where is the emergency evacuation exit?";
    await submit(frame, linkQ, fallback);
    await submit(frame, dismissQ, fallback);
    const inbox = await groups(id);
    await review(id, inbox.find(g => g.question === linkQ), { action: "link", faq_id: draft._id });
    await review(id, inbox.find(g => g.question === dismissQ), { action: "dismiss" });
    const remaining = await groups(id);
    assert.ok(!remaining.some(g => [linkQ, dismissQ].includes(g.question)));

    await admin("PUT", "/admin/faqs/" + draft._id + "?project_id=" + id,
      { question, answer: answerReact + " Reserve online." });
    await page.reload();
    await submit(frame, question, answerReact + " Reserve online.");
    await admin("PATCH", "/admin/faqs/" + draft._id + "/publication?project_id=" + id, { published: false });
    await page.reload();
    await submit(frame, question, fallback);
    await page.goto(htmlUrl);
    frame = page.frameLocator('iframe[title="Library FAQ"]');
    await submit(frame, question, answerHtml + " Bring a library card.");
    const privateAccess = await page.evaluate(async origin => {
      try { await fetch(origin + "/admin/unanswered-questions"); return true; } catch { return false; }
    }, origin);
    assert.equal(privateAccess, false);
    if (process.env.STAGING_SCREENSHOTS) {
      fs.mkdirSync(process.env.STAGING_SCREENSHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.STAGING_SCREENSHOTS, "published-html.png") });
    }
    console.log("Publication, fallback, grouping, review, linking, dismissal and persistence checks passed.");
  } finally {
    await page.close();
  }
};
