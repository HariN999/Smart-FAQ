import test from "node:test";
import assert from "node:assert/strict";
import {
  THEME_STORAGE_KEY,
  applyThemePreference,
  initTheme,
  normalizeThemePreference,
  readThemePreference,
  resolveTheme,
  subscribeSystemTheme,
} from "../theme.js";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

test("defaults invalid or missing theme preferences to system", () => {
  assert.equal(normalizeThemePreference(undefined), "system");
  assert.equal(normalizeThemePreference("purple"), "system");
  assert.equal(readThemePreference(memoryStorage()), "system");
  assert.equal(readThemePreference(memoryStorage({ [THEME_STORAGE_KEY]: "invalid" })), "system");
  assert.equal(readThemePreference(memoryStorage({ [THEME_STORAGE_KEY]: "dark" })), "dark");
});

test("resolves effective theme from preference and OS dark mode", () => {
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("applies color-scheme and persists explicit theme preference without touching auth keys", () => {
  const storage = memoryStorage();
  const root = { dataset: {}, style: {} };
  const darkMedia = () => ({ matches: true });
  assert.deepEqual(initTheme({ root, storage, matchMediaFn: darkMedia }), {
    preference: "system",
    resolved: "dark",
  });
  assert.equal(root.dataset.theme, "dark");
  assert.equal(root.style.colorScheme, "dark");
  assert.equal(storage.getItem("token"), null);
  assert.equal(storage.getItem("intellifaq.adminSession"), null);

  assert.deepEqual(applyThemePreference("light", { root, storage, matchMediaFn: darkMedia }), {
    preference: "light",
    resolved: "light",
  });
  assert.equal(root.dataset.theme, "light");
  assert.equal(root.dataset.themePreference, "light");
  assert.equal(root.style.colorScheme, "light");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "light");
  assert.equal(storage.getItem("token"), null);
});

test("subscribes to OS theme changes and cleans up listener", () => {
  let listener;
  let removed = false;
  const media = {
    matches: false,
    addEventListener: (_event, cb) => { listener = cb; },
    removeEventListener: () => { removed = true; },
  };
  const unsubscribe = subscribeSystemTheme(() => {}, () => media);
  assert.equal(typeof listener, "function");
  unsubscribe();
  assert.equal(removed, true);
});

test("handles unavailable or throwing browser storage without crashing", () => {
  const brokenStorage = {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
  };
  const root = { dataset: {}, style: {} };
  const brokenMatch = () => { throw new Error("Unavailable"); };
  assert.equal(readThemePreference(brokenStorage), "system");
  assert.deepEqual(initTheme({ root, storage: brokenStorage, matchMediaFn: brokenMatch }), {
    preference: "system",
    resolved: "light",
  });
  assert.deepEqual(applyThemePreference("dark", { root, storage: brokenStorage, matchMediaFn: brokenMatch }), {
    preference: "dark",
    resolved: "dark",
  });
  assert.equal(root.dataset.theme, "dark");
  assert.equal(typeof subscribeSystemTheme(() => {}, brokenMatch), "function");
});

test("handles SecurityError thrown by globalThis.localStorage getter itself", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const originalMatch = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      const err = new Error("Access to localStorage is denied");
      err.name = "SecurityError";
      throw err;
    },
  });
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    get() {
      throw new Error("matchMedia unavailable");
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
    if (originalMatch) Object.defineProperty(globalThis, "matchMedia", originalMatch);
    else delete globalThis.matchMedia;
  });

  const root = { dataset: {}, style: {} };
  assert.equal(readThemePreference(), "system");
  assert.deepEqual(initTheme({ root }), { preference: "system", resolved: "light" });
  assert.deepEqual(applyThemePreference("dark", { root }), { preference: "dark", resolved: "dark" });
  assert.equal(root.dataset.theme, "dark");
  assert.equal(root.style.colorScheme, "dark");
  assert.equal(typeof subscribeSystemTheme(() => {}), "function");
});
