// Actual compiled applications, deterministic browser-intercepted API fixtures.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");

const before = process.env.FOUNDATIONS_BEFORE_URL;
const after = process.env.FOUNDATIONS_AFTER_URL;
const output = process.env.REVIEW_SCREENSHOTS;
const longQuestion = "How do I use the international support documentation and find the correct configuration? " + "UnbrokenReference".repeat(8);
const longAnswer = "Open the independently hosted documentation.\nThen follow the project-specific steps.\n" + "ReferenceCode".repeat(12);
const newQuestion = "How can I update my shipping address?";
const newAnswer = "Open the account page, then select Addresses.";
const inboxQuestion = "Can I return an unopened item?";
const linkQuestion = "How do I reach support?";
const dismissQuestion = "Is this a duplicate question?";
const pendingQuestion = "How do I resume an interrupted review?";
const noFaqQuestion = "Where is the regional contact?";
const initialFaqs = {
  default: [
    { _id: "long", question: longQuestion, answer: longAnswer, published: true },
    { _id: "draft", question: "When is the support team available?", answer: "Weekdays, nine to five.", published: false },
  ],
  regional: [],
  empty: [],
};
const group = (id, question, count = 2, extra = {}) =>
  ({ id, question, count, received_at: "2026-12-19T10:00:00Z", ...extra });
const initialGroups = {
  default: [
    group("draft-group", inboxQuestion, 4),
    group("link-group", linkQuestion),
    group("dismiss-group", dismissQuestion, 1),
    group("pending-group", pendingQuestion, 3, {
      pending_draft: { action: "draft", question: pendingQuestion, answer: "Retry the reserved draft." },
    }),
  ],
  regional: [group("regional-group", noFaqQuestion)],
  empty: [],
};

async function fixture(page, origin) {
  const faqs = structuredClone(initialFaqs);
  const groups = structuredClone(initialGroups);
  const writes = [];
  let next = 0;
  let planned;
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/admin/login") return route.fulfill({ json: {
      access_token: "fixture-token", expires_at: Math.floor(Date.now() / 1000) + 3600,
    } });
    if (url.pathname === "/admin/projects") return route.fulfill({ json: [
      { _id: "default", name: "Visitor guide" }, { _id: "regional", name: "Regional website" }, { _id: "empty", name: "Empty website" },
    ] });
    if (/^\/projects\/[^/]+\/widget-settings$/.test(url.pathname)) return route.fulfill({ json: {
      title: "Visitor guide", welcome: "How can we help?", accent: "#0f766e", foreground: "#ffffff", suggestions: [],
    } });
    const pid = url.searchParams.get("project_id");
    const method = req.method();
    const pathname = url.pathname;
    if (pathname === "/admin/unanswered-questions") return route.fulfill({ json: groups[pid] });
    if (pathname === "/admin/faqs" && method === "GET") {
      if (planned && planned.method === method && planned.pathname === pathname) {
        const gate = planned; planned = null; gate.entered.resolve();
        if (await gate.release.promise === "fail") return route.fulfill({ status: 503, json: { detail: "fixture unavailable" } });
      }
      return route.fulfill({ json: faqs[pid] });
    }
    if (!pathname.startsWith("/admin/faqs") && !pathname.startsWith("/admin/unanswered-questions/")) return route.continue();
    const body = req.postData() ? req.postDataJSON() : undefined;
    writes.push({ method, pathname, pid, body });
    if (planned && planned.method === method && planned.pathname === pathname) {
      const gate = planned; planned = null; gate.entered.resolve();
      const result = await gate.release.promise;
      if (result === "fail") return route.fulfill({ status: 503, json: { detail: "fixture unavailable" } });
      if (result === "reserve") {
        const row = groups[pid].find(item => pathname.includes("/" + item.id + "/review"));
        row.pending_draft = structuredClone(body);
        return route.fulfill({ status: 503, json: { detail: "fixture reserved draft" } });
      }
    }
    if (pathname === "/admin/faqs" && method === "POST") {
      faqs[pid].push({ _id: "created-" + (++next), ...body, published: false });
    } else if (pathname.startsWith("/admin/faqs/")) {
      const id = pathname.split("/")[3];
      const faq = faqs[pid].find(item => item._id === id);
      if (!faq) return route.fulfill({ status: 404, json: {} });
      if (method === "DELETE") faqs[pid] = faqs[pid].filter(item => item._id !== id);
      else Object.assign(faq, body);
    } else {
      const id = pathname.split("/")[3];
      const item = groups[pid].find(row => row.id === id);
      if (!item) return route.fulfill({ status: 404, json: {} });
      if (item.pending_draft && JSON.stringify(body) !== JSON.stringify(item.pending_draft)) return route.fulfill({ status: 409, json: {} });
      if (body.action === "draft") faqs[pid].push({ _id: id, question: body.question, answer: body.answer, published: false });
      if (body.action === "link" && !faqs[pid].some(faq => faq._id === body.faq_id)) return route.fulfill({ status: 404, json: {} });
      groups[pid] = groups[pid].filter(row => row.id !== id);
    }
    return route.fulfill({ json: { message: "fixture saved" } });
  });
  return {
    faqs, groups, writes,
    gate(method, pathname) {
      assert.ok(planned == null, "Previous fixture gate not consumed");
      const entered = Promise.withResolvers(), release = Promise.withResolvers();
      planned = { method, pathname, entered, release };
      return { entered: entered.promise, release: release.resolve };
    },
  };
}

async function login(page, origin) {
  await page.goto(origin + "/admin/");
  await page.getByLabel("Username").fill("fixture-admin");
  await page.getByLabel("Password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("region", { name: "Project overview" }).getByText("Total FAQs").waitFor();
}

async function openDrawer(page) {
  const menu = page.getByRole("button", { name: "Open navigation menu" });
  if (await menu.isVisible() && (await menu.getAttribute("aria-expanded")) !== "true") {
    await menu.click();
  }
}
async function openNav(page, name) {
  await openDrawer(page);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("button", { name, exact: true }).click();
}
async function selectProject(page, value) {
  await openDrawer(page);
  await page.getByRole("button", { name: "Website project" }).click();
  await page.locator(`[role="option"][data-value="${value}"]`).click();
}
async function projectId(page) {
  await openDrawer(page);
  return page.getByRole("button", { name: "Website project" }).getAttribute("data-project-id");
}
async function selectInboxGroup(page, question) {
  const back = page.getByRole("button", { name: /Back to question groups/ });
  if (await back.isVisible()) await back.click();
  const row = page.locator(".inbox-master-row").filter({ has: page.getByText(question, { exact: true }) });
  await row.waitFor();
  await row.click();
}

const nav = (page, name) => page.getByRole("navigation", { name: "Project sections" }).getByRole("button", { name, exact: true });
const faq = (page, question) => page.locator(".faq-item:not(.inbox-item)").filter({ has: page.getByText(question, { exact: true }) });
const inbox = (page, question) => page.locator(".inbox-item").filter({ has: page.getByText(question, { exact: true }) });
const button = (scope, label) => scope.getByRole("button", { name: new RegExp("^" + label + "(?: FAQ)?:|^" + label + "$") });
const create = page => page.locator(".faq-create button").first();
const focused = locator => locator.evaluate(el => el === document.activeElement);
const twice = form => form.evaluate(el => {
  el.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
});
async function fit(page) {
  const report = await page.evaluate(() => {
    const visible = [...document.querySelectorAll("button,input,select,textarea")].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
    return {
      width: innerWidth, scroll: document.documentElement.scrollWidth,
      clipped: visible.filter(el => {
        const r = el.getBoundingClientRect();
        const card = el.closest(".card,.section-nav");
        const bounds = card?.getBoundingClientRect();
        return r.left < -1 || r.right > innerWidth + 1 || r.height < 43.5 ||
          (bounds && (r.left < bounds.left - 1 || r.right > bounds.right + 1));
      }).map(el => el.getAttribute("aria-label") || el.textContent.trim() || el.tagName),
    };
  });
  assert.ok(report.scroll <= report.width, JSON.stringify(report));
  assert.deepEqual(report.clipped, [], JSON.stringify(report));
}
async function screenshot(page, version, width, name) {
  if (version === "after") await fit(page);
  await page.screenshot({ path: path.join(output, "review-" + version + "-" + width + "-" + name + ".png"), fullPage: true, animations: "disabled" });
}
async function fillCreate(page) {
  await page.getByLabel("New FAQ question").fill(newQuestion);
  await page.getByLabel("New FAQ answer").fill(newAnswer);
}
async function runBefore(page, width, data) {
  const shot = name => screenshot(page, "before", width, name);
  await openNav(page, "FAQs");
  await page.getByText("Showing 2 of 2 FAQs").waitFor();
  await shot("faq-list-long-content");
  await fillCreate(page);
  await shot("faq-create");
  const adding = data.gate("POST", "/admin/faqs");
  await create(page).click();
  await adding.entered;
  await shot("faq-create-pending");
  page.once("dialog", dialog => dialog.dismiss());
  adding.release("fail");
  await create(page).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(el => (el.textContent === "Add FAQ" || el.textContent === "Add FAQ as draft") && !el.disabled));
  await shot("faq-create-failure");
  await create(page).click();
  await faq(page, newQuestion).waitFor();
  await button(faq(page, newQuestion), "Edit").click();
  await shot("faq-edit");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await openNav(page, "Unanswered questions");
  await selectInboxGroup(page, inboxQuestion);
  await inbox(page, inboxQuestion).waitFor();
  await shot("inbox-list");
  await button(inbox(page, inboxQuestion), "Create draft FAQ").click();
  await inbox(page, inboxQuestion).getByLabel("Answer", { exact: true }).fill("Returns are accepted within 30 days.");
  await shot("inbox-create-draft");
  await inbox(page, inboxQuestion).getByRole("button", { name: "Cancel", exact: true }).click();
  await selectInboxGroup(page, linkQuestion);
  await button(inbox(page, linkQuestion), "Link existing FAQ").click();
  await inbox(page, linkQuestion).getByLabel("Existing FAQ").selectOption("draft");
  await shot("inbox-link");
  await inbox(page, linkQuestion).getByRole("button", { name: "Cancel", exact: true }).click();
  await selectInboxGroup(page, dismissQuestion);
  await button(inbox(page, dismissQuestion), "Dismiss").click();
  await shot("inbox-dismiss");
  await inbox(page, dismissQuestion).getByRole("button", { name: "Cancel", exact: true }).click();
  await selectProject(page, "regional");
  await selectInboxGroup(page, noFaqQuestion);
  await button(inbox(page, noFaqQuestion), "Link existing FAQ").click();
  await inbox(page, noFaqQuestion).getByLabel("Existing FAQ").waitFor();
  await shot("inbox-no-eligible-faq");
  await inbox(page, noFaqQuestion).getByRole("button", { name: "Cancel", exact: true }).click();
  await selectProject(page, "empty");
  await page.getByText("No unanswered questions for this project yet.").waitFor();
  await shot("inbox-empty");
  await openNav(page, "FAQs");
  await page.getByText("No FAQs yet. Add your first one above!").waitFor();
  await shot("faq-empty");
}

async function runAfter(page, width, data) {
  const shot = name => screenshot(page, "after", width, name);
  const count = (shown, total) => page.getByText("Showing " + shown + " of " + total + " FAQs", { exact: true }).waitFor();
  await openNav(page, "FAQs");
  await count(2, 2);
  const oldPublished = faq(page, longQuestion);
  const oldDraft = faq(page, initialFaqs.default[1].question);
  assert.equal(await oldPublished.locator(".publication-badge").textContent(), "Published");
  assert.equal(await oldDraft.locator(".publication-badge").textContent(), "Draft");
  await shot("faq-list-long-content");
  await fillCreate(page);
  await shot("faq-create");
  const createForm = page.locator(".faq-create");
  const adding = data.gate("POST", "/admin/faqs");
  await create(page).click();
  await adding.entered;
  await twice(createForm);
  assert.equal(data.writes.filter(w => w.pathname === "/admin/faqs" && w.method === "POST").length, 1);
  assert.ok(await create(page).isDisabled());
  assert.ok(await page.getByLabel("New FAQ answer").evaluate(el => el.readOnly));
  await shot("faq-create-pending");
  adding.release("fail");
  const createError = createForm.getByRole("alert");
  await createError.waitFor();
  assert.equal(await page.getByLabel("New FAQ question").inputValue(), newQuestion);
  assert.equal(await page.getByLabel("New FAQ answer").inputValue(), newAnswer);
  assert.ok(await focused(createError));
  assert.equal(data.faqs.default.length, 2);
  await shot("faq-create-failure");
  await page.getByRole("button", { name: "Check existing FAQs" }).click();
  await count(2, 2);
  await create(page).click();
  await count(3, 3);
  const row = faq(page, newQuestion);
  assert.equal(await row.locator(".publication-badge").textContent(), "Draft");
  assert.equal(data.faqs.default.at(-1).published, false);
  assert.deepEqual(data.writes.at(-1).body, { question: newQuestion, answer: newAnswer });
  assert.ok(await focused(page.getByLabel("New FAQ question")));
  const id = data.faqs.default.at(-1)._id;
  const edit = button(row, "Edit");
  await edit.focus();
  await page.keyboard.press("Enter");
  const editor = row.locator("form");
  const questionInput = editor.getByLabel("Question", { exact: true });
  assert.ok(await focused(questionInput));
  await page.keyboard.press("Tab");
  const answerInput = editor.getByLabel("Answer", { exact: true });
  assert.ok(await answerInput.evaluate(el => el === document.activeElement && el.matches(":focus-visible") &&
    parseFloat(getComputedStyle(el).outlineWidth) >= 2));
  await answerInput.fill("A revised address answer.");
  await shot("faq-edit");
  const save = data.gate("PUT", "/admin/faqs/" + id);
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await save.entered;
  await twice(editor);
  assert.equal(data.writes.filter(w => w.method === "PUT").length, 1);
  await shot("faq-edit-pending");
  save.release("fail");
  await row.getByRole("alert").waitFor();
  assert.equal(await answerInput.inputValue(), "A revised address answer.");
  assert.ok(await focused(row.getByRole("alert")));
  assert.equal(await oldDraft.getByRole("alert").count(), 0);
  await shot("faq-edit-failure");
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await row.getByText("A revised address answer.", { exact: true }).waitFor();
  assert.ok(await focused(button(row, "Edit")));
  await button(row, "Edit").click();
  await answerInput.fill("Discard this edit.");
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.ok(await focused(button(row, "Edit")));
  await row.getByText("A revised address answer.", { exact: true }).waitFor();
  for (const [label, expected] of [["Publish", true], ["Unpublish", false]]) {
    const route = "/admin/faqs/" + id + "/publication";
    const gate = data.gate("PATCH", route);
    const prior = data.writes.length;
    const toggle = button(row, label);
    await toggle.click();
    await gate.entered;
    assert.ok(await toggle.isDisabled());
    await toggle.evaluate(el => el.click());
    assert.equal(data.writes.length, prior + 1);
    assert.equal(await row.locator(".publication-badge").textContent(), expected ? "Draft" : "Published");
    await shot("faq-" + label.toLowerCase() + "-pending");
    gate.release(label === "Publish" ? "fail" : "ok");
    if (label === "Publish") {
      await row.getByRole("alert").waitFor();
      assert.equal(await oldPublished.getByRole("alert").count(), 0);
      assert.ok(await focused(row.getByRole("alert")));
      await shot("faq-publication-failure");
      await toggle.click();
    }
    await row.getByText(expected ? "Published" : "Draft", { exact: true }).waitFor();
    assert.equal(data.faqs.default.find(item => item._id === id).published, expected);
    assert.ok(await focused(button(row, expected ? "Unpublish" : "Publish")));
  }
  const prior = data.writes.length;
  page.once("dialog", async dialog => { assert.match(dialog.message(), /delete this FAQ/i); await dialog.dismiss(); });
  await button(row, "Delete").click();
  assert.equal(data.writes.length, prior);
  await row.waitFor();
  const deletion = data.gate("DELETE", "/admin/faqs/" + id);
  page.once("dialog", dialog => dialog.accept());
  await button(row, "Delete").click();
  await deletion.entered;
  assert.ok(await button(row, "Delete").isDisabled());
  await shot("faq-delete-pending");
  deletion.release("fail");
  await row.getByRole("alert").waitFor();
  await shot("faq-delete-failure");
  page.once("dialog", dialog => dialog.accept());
  await button(row, "Delete").click();
  await count(2, 2);
  assert.equal(await row.count(), 0);
  assert.ok(await focused(page.locator("[data-faq-heading]")));
  await page.getByRole("searchbox").fill("not present");
  await page.getByText("No FAQs match these filters.").waitFor();
  await shot("faq-no-results");
  await page.getByRole("button", { name: "Clear filters" }).click();

  await openNav(page, "Unanswered questions");
  const draftGroup = inbox(page, inboxQuestion), linkGroup = inbox(page, linkQuestion);
  await selectInboxGroup(page, inboxQuestion);
  await draftGroup.waitFor();
  await shot("inbox-list");
  await button(draftGroup, "Create draft FAQ").click();
  assert.ok(await focused(draftGroup.getByLabel("FAQ question")));
  await draftGroup.getByLabel("Answer", { exact: true }).fill("Returns are accepted within 30 days.");
  await shot("inbox-create-draft");
  const review = data.gate("POST", "/admin/unanswered-questions/draft-group/review");
  await button(draftGroup, "Save draft").click();
  await review.entered;
  await twice(draftGroup.locator("form"));
  assert.equal(data.writes.filter(w => w.pathname.includes("draft-group/review")).length, 1);
  await shot("inbox-draft-pending");
  review.release("reserve");
  await draftGroup.getByRole("alert").waitFor();
  assert.equal(await draftGroup.getByLabel("Answer", { exact: true }).inputValue(), "Returns are accepted within 30 days.");
  assert.ok(await focused(draftGroup.getByRole("alert")));
  await shot("inbox-draft-failure");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await selectInboxGroup(page, inboxQuestion);
  await draftGroup.getByText("Pending draft", { exact: true }).waitFor();
  assert.ok(await draftGroup.getByLabel("FAQ question").evaluate(el => el.readOnly));
  await shot("inbox-resume-draft");
  await button(draftGroup, "Resume draft save").click();
  await draftGroup.waitFor({ state: "detached" });
  assert.ok(await focused(page.locator("[data-inbox-heading]")));
  assert.equal(data.faqs.default.find(row => row._id === "draft-group").published, false);
  await selectInboxGroup(page, linkQuestion);
  assert.ok(await linkGroup.isVisible());
  const failedLink = data.gate("GET", "/admin/faqs");
  await button(linkGroup, "Link existing FAQ").click();
  await failedLink.entered;
  failedLink.release("fail");
  await linkGroup.getByRole("alert").waitFor();
  await button(linkGroup, "Link existing FAQ").click();
  await linkGroup.getByLabel("Existing FAQ").selectOption("draft");
  await shot("inbox-link");
  await linkGroup.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.ok(await focused(button(linkGroup, "Link existing FAQ")));
  await button(linkGroup, "Link existing FAQ").click();
  await linkGroup.getByLabel("Existing FAQ").selectOption("draft");
  const linkGate = data.gate("POST", "/admin/unanswered-questions/link-group/review");
  await button(linkGroup, "Link FAQ").click();
  await linkGate.entered;
  linkGate.release("fail");
  await linkGroup.getByRole("alert").waitFor();
  assert.equal(await linkGroup.getByLabel("Existing FAQ").inputValue(), "draft");
  await shot("inbox-link-failure");
  await button(linkGroup, "Link FAQ").click();
  await linkGroup.waitFor({ state: "detached" });
  await selectInboxGroup(page, dismissQuestion);
  const dismissGroup = inbox(page, dismissQuestion);
  await button(dismissGroup, "Dismiss").click();
  await shot("inbox-dismiss");
  await dismissGroup.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.ok(await focused(button(dismissGroup, "Dismiss")));
  await button(dismissGroup, "Dismiss").click();
  await button(dismissGroup, "Confirm dismissal").click();
  await dismissGroup.waitFor({ state: "detached" });
  await selectInboxGroup(page, pendingQuestion);
  const pendingGroup = inbox(page, pendingQuestion);
  await pendingGroup.getByText("Pending draft", { exact: true }).waitFor();
  await button(pendingGroup, "Resume draft save").click();
  await pendingGroup.waitFor({ state: "detached" });
  assert.deepEqual(data.groups.default, []);
  assert.equal(data.faqs.default.find(row => row._id === "pending-group").published, false);
  await page.getByText(/No unanswered questions for this project yet/).waitFor();
  await shot("inbox-empty");
  await openNav(page, "FAQs");
  await count(4, 4);
  await page.getByLabel("New FAQ question").fill("Unfinished input");
  page.once("dialog", dialog => dialog.dismiss());
  await selectProject(page, "regional");
  assert.equal(await projectId(page), "default");
  assert.equal(await page.getByLabel("New FAQ question").inputValue(), "Unfinished input");
  page.once("dialog", dialog => dialog.accept());
  await selectProject(page, "regional");
  await page.getByText("No FAQs yet. Add your first one above!").waitFor();
  assert.equal(await page.getByLabel("New FAQ question").inputValue(), "");
  await shot("faq-empty");
  await openNav(page, "Unanswered questions");
  await selectInboxGroup(page, noFaqQuestion);
  const regional = inbox(page, noFaqQuestion);
  await button(regional, "Link existing FAQ").click();
  await regional.getByText(/No FAQs are available to link/).waitFor();
  assert.ok(await button(regional, "Link FAQ").isDisabled());
  await shot("inbox-no-eligible-faq");
  await regional.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.deepEqual(data.faqs.regional, []);
  assert.equal(data.groups.regional.length, 1);
  assert.ok(data.writes.every(write => write.pid === "default"));
  console.log("FAQ/inbox mutation, retry, focus, bounds and isolation fixture assertions:", width, "px");
}

test("FAQ/inbox workflow screenshots and focused regression checks at four widths", async t => {
  assert.ok(after && output, "Set fixture server and screenshot paths");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const width of [320, 375, 768, 1280]) {
    for (const [version, origin] of [["before", before], ["after", after]]) {
      if (!origin) continue;
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      page.setDefaultTimeout(10000);
      try {
        const data = await fixture(page, origin);
        await login(page, origin);
        if (version === "before") await runBefore(page, width, data);
        else await runAfter(page, width, data);
      } finally {
        await page.close();
      }
    }
  }
});
