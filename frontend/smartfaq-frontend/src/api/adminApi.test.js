import assert from "node:assert/strict";
import test from "node:test";

import {
  AdminAuthError,
  addFaq,
  adminLogin,
  createProject,
  deleteFaq,
  fetchFaqs,
  fetchProjects,
  reviewQuestion,
  fetchUnansweredQuestions,
  setFaqPublication,
  updateFaq,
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
    () => fetchFaqs("expired", "default"),
    () => addFaq("expired", "default", { question: "Q", answer: "A" }),
    () => updateFaq("expired", "default", "1", { question: "Q", answer: "A" }),
    () => setFaqPublication("expired", "default", "1", true),
    () => deleteFaq("expired", "default", "1"),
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
