// Client-only appearance preference (System / Light / Dark).
// Never persists auth tokens or modifies server-side project or widget settings.
export const THEME_STORAGE_KEY = "intellifaq.theme";
export const THEME_PREFERENCES = ["system", "light", "dark"];

export function normalizeThemePreference(value) {
  return THEME_PREFERENCES.includes(value) ? value : "system";
}

export function readThemePreference(storage = globalThis.localStorage) {
  try {
    return normalizeThemePreference(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function resolveTheme(preference, systemPrefersDark = false) {
  const normalized = normalizeThemePreference(preference);
  if (normalized === "system") return systemPrefersDark ? "dark" : "light";
  return normalized;
}

function systemPrefersDark(matchMediaFn = globalThis.matchMedia) {
  try {
    return Boolean(matchMediaFn?.("(prefers-color-scheme: dark)")?.matches);
  } catch {
    return false;
  }
}

export function applyThemePreference(
  preference,
  {
    root = globalThis.document?.documentElement,
    storage = globalThis.localStorage,
    matchMediaFn = globalThis.matchMedia,
    persist = true,
  } = {},
) {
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
  return applyThemePreference(readThemePreference(options.storage), { ...options, persist: false });
}

export function subscribeSystemTheme(onChange, matchMediaFn = globalThis.matchMedia) {
  let media;
  try {
    media = matchMediaFn?.("(prefers-color-scheme: dark)");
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
