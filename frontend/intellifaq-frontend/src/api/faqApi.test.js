import assert from "node:assert/strict";
import test from "node:test";
import { askQuestion, FaqRequestError, NO_MATCH_ANSWER, retryAfterDeadline } from "./faqApi.js";

function mockFetch(t, reply) {
  const old = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return reply();
  };
  t.after(() => { globalThis.fetch = old; });
  return calls;
}

test("preserves the default-project POST contract and returned published answer", async t => {
  const data = { answer: "Open the dashboard.\nBring your account ID.", confidence: 0.87 };
  const calls = mockFetch(t, () => Response.json(data));
  assert.deepEqual(await askQuestion(" Where is my account? "), { ...data, noMatch: false });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/ask$/);
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(calls[0].options.headers, { "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(calls[0].options.body), { question: " Where is my account? " });
});

test("scopes standalone ask requests when an explicit project_id is provided", async t => {
  const data = { answer: "Project answer.", confidence: 0.91 };
  const calls = mockFetch(t, () => Response.json(data));
  assert.deepEqual(await askQuestion("Hours?", "docs"), { ...data, noMatch: false });
  assert.deepEqual(JSON.parse(calls[0].options.body), { project_id: "docs", question: "Hours?" });
});

test("uses the existing exact fallback, not a client-side score threshold", async t => {
  let data = { answer: NO_MATCH_ANSWER, confidence: -0.2 };
  mockFetch(t, () => Response.json(data));
  assert.deepEqual(await askQuestion("unknown"), { ...data, noMatch: true });
  data = { answer: "A published answer", confidence: 0 };
  assert.deepEqual(await askQuestion("question"), { ...data, noMatch: false });
  data = { answer: "Legacy answer", confidence: null };
  assert.deepEqual(await askQuestion("question"), { ...data, noMatch: false });
});

test("classifies 429 without parsing error bodies or automatically retrying", async t => {
  const calls = mockFetch(t, () => new Response("not JSON", { status: 429, headers: { "Retry-After": "10" } }));
  const start = Date.now();
  await assert.rejects(askQuestion("retry"), err => {
    assert.ok(err instanceof FaqRequestError);
    assert.equal(err.kind, "throttled");
    assert.equal(err.status, 429);
    assert.ok(err.retryAt >= start + 10000 && err.retryAt <= Date.now() + 10000);
    return true;
  });
  assert.equal(calls.length, 1);
});

test("parses seconds, HTTP-date, expired, missing and invalid Retry-After", () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  assert.equal(retryAfterDeadline(" 12 ", now), now + 12000);
  assert.equal(retryAfterDeadline("0", now), now);
  assert.equal(retryAfterDeadline("Sun, 20 Dec 2026 12:00:30 GMT", now), now + 30000);
  assert.equal(retryAfterDeadline("Sun, 20 Dec 2026 11:59:00 GMT", now), now);
  for (const value of [null, "", "-1", "0.5", "invalid", "999999999999999999999"]) {
    assert.equal(retryAfterDeadline(value, now), null);
  }
});

test("treats HTTP failures, even answer-shaped bodies, as HTTP errors", async t => {
  let status = 422;
  const calls = mockFetch(t, () => Response.json({ answer: "Never show this", confidence: 0.9 }, { status }));
  for (status of [400, 401, 404, 413, 422, 500, 503]) {
    await assert.rejects(askQuestion("question"), { kind: "http", status });
  }
  assert.equal(calls.length, 7);
});

test("rejects malformed successful JSON and invalid bodies, including missing score", async t => {
  let reply;
  mockFetch(t, () => reply);
  for (const data of [null, [], {}, { answer: "" }, { answer: "Answer" },
    { answer: "Answer", confidence: "0.9" }, { answer: "Answer", confidence: 2 },
    { answer: " ", confidence: 0 }, { answer: 123, confidence: 0.9 }]) {
    reply = Response.json(data);
    await assert.rejects(askQuestion("question"), { kind: "malformed" });
  }
  reply = new Response("<html>invalid</html>");
  await assert.rejects(askQuestion("question"), { kind: "malformed" });
});

test("classifies a rejected fetch as a network error, without exposing details", async t => {
  const calls = mockFetch(t, () => { throw new TypeError("internal network detail"); });
  await assert.rejects(askQuestion("question"), { kind: "network", message: "network" });
  assert.equal(calls.length, 1);
});
