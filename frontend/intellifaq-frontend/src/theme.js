// Client-only appearance preference (System / Light / Dark).
// Never persists auth tokens or modifies server-side project or widget settings.
export const THEME_STORAGE_KEY = "intellifaq.theme";
export const THEME_PREFERENCES = ["system", "light", "dark"];

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function defaultMatchMedia() {
  try {
    return globalThis.matchMedia ?? null;
  } catch {
    return null;
  }
}

export function normalizeThemePreference(value) {
  return THEME_PREFERENCES.includes(value) ? value : "system";
}

export function readThemePreference(storage) {
  try {
    const target = arguments.length ? storage : defaultStorage();
    return normalizeThemePreference(target?.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function resolveTheme(preference, systemPrefersDark = false) {
  const normalized = normalizeThemePreference(preference);
  if (normalized === "system") return systemPrefersDark ? "dark" : "light";
  return normalized;
}

function systemPrefersDark(matchMediaFn) {
  try {
    const fn = arguments.length ? matchMediaFn : defaultMatchMedia();
    return Boolean(fn?.("(prefers-color-scheme: dark)")?.matches);
  } catch {
    return false;
  }
}

export function applyThemePreference(preference, options = {}) {
  const root = "root" in options ? options.root : globalThis.document?.documentElement;
  const storage = "storage" in options ? options.storage : defaultStorage();
  const matchMediaFn = "matchMediaFn" in options ? options.matchMediaFn : defaultMatchMedia();
  const persist = "persist" in options ? options.persist : true;
  const normalized = normalizeThemePreference(preference);
  const resolved = resolveTheme(normalized, systemPrefersDark(matchMediaFn));
  if (root?.dataset) {
    root.dataset.theme = resolved;
    root.dataset.themePreference = normalized;
  }
  if (root?.style) {
    root.style.colorScheme = resolved;
  }
  if (persist) {
    try {
      storage?.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      /* Storage may be unavailable in restricted contexts. */
    }
  }
  return { preference: normalized, resolved };
}

export function initTheme(options = {}) {
  const storage = "storage" in options ? options.storage : defaultStorage();
  return applyThemePreference(readThemePreference(storage), { ...options, storage, persist: false });
}

export function subscribeSystemTheme(onChange, matchMediaFn) {
  let media;
  try {
    const fn = arguments.length >= 2 ? matchMediaFn : defaultMatchMedia();
    media = fn?.("(prefers-color-scheme: dark)");
  } catch {
    return () => {};
  }
  if (!media?.addEventListener) return () => {};
  const listener = (event) => {
    if (readThemePreference() === "system") {
      const dark = typeof event?.matches === "boolean" ? event.matches : Boolean(media.matches);
      const next = { preference: "system", resolved: resolveTheme("system", dark) };
      const root = globalThis.document?.documentElement;
      if (root?.dataset) {
        root.dataset.theme = next.resolved;
        root.dataset.themePreference = "system";
      }
      if (root?.style) {
        root.style.colorScheme = next.resolved;
      }
      onChange?.(next);
    }
  };
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
