import { useEffect, useState } from "react";
import { applyThemePreference, readThemePreference, subscribeSystemTheme } from "../theme.js";

function ThemeIcon({ value }) {
  if (value === "system") {
    return (
      <svg className="theme-icon" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8m-4-4v4" />
      </svg>
    );
  }
  if (value === "light") {
    return (
      <svg className="theme-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
      </svg>
    );
  }
  return (
    <svg className="theme-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    </svg>
  );
}

const OPTIONS = [
  { value: "system", label: "System theme" },
  { value: "light", label: "Light theme" },
  { value: "dark", label: "Dark theme" },
];

export default function ThemeControl() {
  const [preference, setPreference] = useState(() => readThemePreference());

  useEffect(() => {
    applyThemePreference(preference, { persist: false });
    return subscribeSystemTheme(({ preference: next }) => setPreference(next));
  }, [preference]);

  function select(next) {
    setPreference(next);
    applyThemePreference(next);
  }

  return (
    <div className="theme-seg" role="group" aria-label="Color theme">
      {OPTIONS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          className="theme-seg-btn"
          aria-label={label}
          title={label}
          aria-pressed={preference === value}
          onClick={() => select(value)}
        >
          <ThemeIcon value={value} />
        </button>
      ))}
    </div>
  );
}
