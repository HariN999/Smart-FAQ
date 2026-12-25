import assert from "node:assert/strict";
import test from "node:test";

import {
  AdminAuthError,
  addFaq,
  adminLogin,
  createProject,
  deleteFaq,
  deleteProject,
  fetchFaqs,
  fetchProjects,
  reviewQuestion,
  fetchUnansweredQuestions,
  setFaqPublication,
  testProjectSearch,
  updateFaq,
  fetchSystemUpdates,
  checkSystemUpdates,
  setUpdatePreferences,
  dismissSystemUpdate,
} from "./adminApi.js";

function withMockFetch(status, body = {}) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  return () => {
    globalThis.fetch = originalFetch;
  };
}

test("admin endpoints throw AdminAuthError on 401 and 403", async () => {
  const calls = [
    () => fetchProjects("expired"),
    () => fetchUnansweredQuestions("expired", "default"),
    () => reviewQuestion("expired", "default", "1", { action: "dismiss" }),
    () => createProject("expired", "Saaram"),
    () => deleteProject("expired", "default"),
    () => fetchFaqs("expired", "default"),
    () => addFaq("expired", "default", { question: "Q", answer: "A" }),
    () => updateFaq("expired", "default", "1", { question: "Q", answer: "A" }),
    () => setFaqPublication("expired", "default", "1", true),
    () => testProjectSearch("expired", "default", "When?"),
    () => deleteFaq("expired", "default", "1"),
    () => fetchSystemUpdates("expired"),
    () => checkSystemUpdates("expired"),
    () => setUpdatePreferences("expired", false),
    () => dismissSystemUpdate("expired", "1.1.0"),
  ];

  for (const status of [401, 403]) {
    const restore = withMockFetch(status, { detail: "Invalid token" });
    try {
      for (const call of calls) {
        await assert.rejects(call, (err) => {
          assert.ok(err instanceof AdminAuthError);
          assert.match(err.message, /session expired/i);
          return true;
        });
      }
    } finally {
      restore();
    }
  }
});

test("non-auth HTTP errors do not throw AdminAuthError", async () => {
  const restore = withMockFetch(500);
  try {
    await assert.rejects(
      () => fetchProjects("valid"),
      (err) => {
        assert.equal(err instanceof AdminAuthError, false);
        assert.equal(err.message, "Request failed (500)");
        return true;
      },
    );
  } finally {
    restore();
  }
});

test("adminLogin failure throws standard login error instead of AdminAuthError", async () => {
  const restore = withMockFetch(401, { detail: "Invalid username or password" });
  try {
    await assert.rejects(
      () => adminLogin("admin", "wrong"),
      (err) => {
        assert.equal(err instanceof AdminAuthError, false);
        assert.equal(err.message, "Login failed");
        return true;
      },
    );
  } finally {
    restore();
  }
});

test("testProjectSearch posts to project-scoped test-search endpoint with bearer token", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        answer: "9 AM",
        confidence: 0.91,
        matched: true,
        matched_question: "Opening hours?",
      }),
    };
  };
  try {
    const result = await testProjectSearch("valid-token", "site/a", "When open?");
    assert.match(captured.url, /\/admin\/projects\/site%2Fa\/test-search$/);
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.init.headers.Authorization, "Bearer valid-token");
    assert.deepEqual(JSON.parse(captured.init.body), { question: "When open?" });
    assert.equal(result.matched, true);
    assert.equal(result.matched_question, "Opening hours?");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("deleteProject sends DELETE to encoded project endpoint with bearer token", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({ message: "Project deleted", project_id: "site/a", deleted_faqs: 2, deleted_unanswered_questions: 1 }),
    };
  };
  try {
    const result = await deleteProject("valid-token", "site/a");
    assert.match(captured.url, /\/admin\/projects\/site%2Fa$/);
    assert.equal(captured.init.method, "DELETE");
    assert.equal(captured.init.headers.Authorization, "Bearer valid-token");
    assert.equal(result.deleted_faqs, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("system update API helpers hit expected endpoints and payloads", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  try {
    await fetchSystemUpdates("tok");
    await checkSystemUpdates("tok");
    await setUpdatePreferences("tok", false);
    await dismissSystemUpdate("tok", "1.1.0");
    assert.match(calls[0].url, /\/admin\/system\/updates$/);
    assert.equal(calls[0].method, "GET");
    assert.match(calls[1].url, /\/admin\/system\/updates\/check$/);
    assert.equal(calls[1].method, "POST");
    assert.match(calls[2].url, /\/admin\/system\/updates\/preferences$/);
    assert.equal(calls[2].method, "PUT");
    assert.deepEqual(JSON.parse(calls[2].body), { auto_check_enabled: false });
    assert.match(calls[3].url, /\/admin\/system\/updates\/dismiss$/);
    assert.equal(calls[3].method, "POST");
    assert.deepEqual(JSON.parse(calls[3].body), { version: "1.1.0" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
