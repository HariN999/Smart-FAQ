(() => {
  const KEY = "intellifaq.theme";
  const VALID = new Set(["system", "light", "dark"]);
  const media = () => {
    try { return window.matchMedia("(prefers-color-scheme: dark)"); } catch { return null; }
  };
  const readPref = () => {
    try {
      const value = window.localStorage.getItem(KEY);
      return VALID.has(value) ? value : "system";
    } catch {
      return "system";
    }
  };
  const writePref = (value) => {
    try {
      if (value === "system") window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, value);
    } catch {
      // Ignore storage access errors in private/restricted browsers.
    }
  };

  function apply(pref) {
    const m = media();
    const effective = pref === "system" ? (m?.matches ? "dark" : "light") : pref;
    const root = document.documentElement;
    root.dataset.themePreference = pref;
    root.dataset.theme = effective;
    root.style.colorScheme = effective;
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeChoice === pref));
    });
  }

  let pref = readPref();
  apply(pref);
  document.addEventListener("DOMContentLoaded", () => {
    apply(pref);
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        pref = btn.dataset.themeChoice;
        writePref(pref);
        apply(pref);
      });
    });
    const m = media();
    m?.addEventListener("change", () => {
      if (pref === "system") apply("system");
    });
  });
})();
