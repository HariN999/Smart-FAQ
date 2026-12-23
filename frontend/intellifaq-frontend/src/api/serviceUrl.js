const configuredUrl = import.meta.env?.VITE_INTELLIFAQ_URL;
export const serviceUrl = configuredUrl === "same-origin"
  ? window.location.origin
  : (configuredUrl || "http://127.0.0.1:8000").replace(/\/+$/, "");
