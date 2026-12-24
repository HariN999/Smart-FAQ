import assert from "node:assert/strict";
import test from "node:test";

import { clearSession, persistSession, readSession, saveSession } from "./adminSession.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    _map: map,
  };
}

function withStorage(localDesc, sessionDesc, fn) {
  const origLocal = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const origSession = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, ...localDesc });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, ...sessionDesc });
  try {
    fn();
  } finally {
    if (origLocal) Object.defineProperty(globalThis, "localStorage", origLocal);
    else delete globalThis.localStorage;
    if (origSession) Object.defineProperty(globalThis, "sessionStorage", origSession);
    else delete globalThis.sessionStorage;
  }
}

test("saves, restores, and clears valid sessions while removing legacy token", () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  local.setItem("token", "legacy-jwt");
  withStorage({ value: local }, { value: session }, () => {
    const saved = saveSession("fresh-jwt", 2000);
    assert.deepEqual(saved, { token: "fresh-jwt", expiresAt: 2000 });
    const restored = readSession(1000 * 1000);
    assert.deepEqual(restored, saved);
    assert.equal(local.getItem("token"), null);
    clearSession();
    assert.equal(readSession(1000 * 1000), null);
  });
});

test("discards expired, invalid, and malformed sessions safely", () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  withStorage({ value: local }, { value: session }, () => {
    saveSession("expired-jwt", 10);
    assert.equal(readSession(10_000), null);
    session.setItem("intellifaq.adminSession", "{broken-json");
    assert.equal(readSession(1000), null);
    session.setItem("intellifaq.adminSession", JSON.stringify({ token: "", expiresAt: 9999 }));
    assert.equal(readSession(1000), null);
  });
});

test("handles SecurityError from localStorage getter without crashing", () => {
  const session = createMemoryStorage();
  const throwingGetter = () => {
    throw new DOMException("Storage disabled", "SecurityError");
  };
  withStorage({ get: throwingGetter }, { value: session }, () => {
    const result = persistSession("jwt-1", 5000);
    assert.equal(result.persisted, true);
    assert.deepEqual(readSession(1000), result.session);
    assert.doesNotThrow(() => clearSession());
  });
});

test("handles SecurityError from sessionStorage getter and methods safely", () => {
  const throwingGetter = () => {
    throw new DOMException("Storage disabled", "SecurityError");
  };
  withStorage({ get: throwingGetter }, { get: throwingGetter }, () => {
    assert.equal(readSession(1000), null);
    const result = persistSession("mem-only", 5000);
    assert.equal(result.persisted, false);
    assert.deepEqual(result.session, { token: "mem-only", expiresAt: 5000 });
    assert.deepEqual(saveSession("mem-only", 5000), { token: "mem-only", expiresAt: 5000 });
    assert.doesNotThrow(() => clearSession());
  });

  const throwingMethods = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
  };
  withStorage({ value: throwingMethods }, { value: throwingMethods }, () => {
    assert.equal(readSession(1000), null);
    const result = persistSession("mem-only", 5000);
    assert.equal(result.persisted, false);
    assert.deepEqual(result.session, { token: "mem-only", expiresAt: 5000 });
    assert.doesNotThrow(() => clearSession());
  });
});

test("clears stale stored session when write fails and removal succeeds", () => {
  const local = createMemoryStorage();
  const base = createMemoryStorage();
  const futureExpiry = Math.floor(Date.now() / 1000) + 3600;
  base.setItem("intellifaq.adminSession", JSON.stringify({ token: "stale-jwt", expiresAt: futureExpiry }));
  const writeFailing = {
    getItem: (key) => base.getItem(key),
    setItem: () => { throw new DOMException("Quota exceeded", "QuotaExceededError"); },
    removeItem: (key) => base.removeItem(key),
  };
  withStorage({ value: local }, { value: writeFailing }, () => {
    const result = persistSession("new-mem-jwt", futureExpiry + 60);
    assert.equal(result.persisted, false);
    assert.deepEqual(result.session, { token: "new-mem-jwt", expiresAt: futureExpiry + 60 });
    assert.equal(readSession(), null);
    assert.equal(base.getItem("intellifaq.adminSession"), null);
  });
});

test("continues with in-memory session when write and removal both fail", () => {
  const local = createMemoryStorage();
  const futureExpiry = Math.floor(Date.now() / 1000) + 3600;
  const stale = JSON.stringify({ token: "stale-jwt", expiresAt: futureExpiry });
  const map = new Map([["intellifaq.adminSession", stale]]);
  const writeAndRemoveFailing = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: () => { throw new DOMException("Quota exceeded", "QuotaExceededError"); },
    removeItem: () => { throw new DOMException("Removal blocked", "SecurityError"); },
  };
  withStorage({ value: local }, { value: writeAndRemoveFailing }, () => {
    const result = persistSession("new-mem-jwt", futureExpiry + 60);
    assert.equal(result.persisted, false);
    assert.deepEqual(result.session, { token: "new-mem-jwt", expiresAt: futureExpiry + 60 });
  });
});

test("returns non-persisted session when sessionStorage is undefined", () => {
  const local = createMemoryStorage();
  withStorage({ value: local }, { value: undefined }, () => {
    assert.equal(readSession(1000), null);
    const result = persistSession("mem-only", 5000);
    assert.equal(result.persisted, false);
    assert.deepEqual(result.session, { token: "mem-only", expiresAt: 5000 });
    assert.doesNotThrow(() => clearSession());
  });
});
