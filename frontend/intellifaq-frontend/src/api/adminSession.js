// Tab-scoped bearer session. Never persist tokens in localStorage.
const KEY = "intellifaq.adminSession";

function removeLegacyToken() {
  try {
    globalThis.localStorage?.removeItem("token"); // Remove sessions created by older versions.
  } catch { /* Ignore blocked or restricted browser storage. */ }
}

export function readSession(now = Date.now()) {
  removeLegacyToken();
  try {
    const session = JSON.parse(globalThis.sessionStorage?.getItem(KEY));
    if (typeof session?.token === "string" && session.token &&
        Number.isFinite(session.expiresAt) && session.expiresAt * 1000 > now) return session;
  } catch { /* Discard malformed or unavailable storage. */ }
  clearSession();
  return null;
}

export function persistSession(token, expiresAt) {
  const session = { token, expiresAt };
  let persisted = false;
  try {
    if (globalThis.sessionStorage) {
      globalThis.sessionStorage.setItem(KEY, JSON.stringify(session));
      persisted = true;
    }
  } catch {
    // Best-effort cleanup so a stale stored session cannot be restored on refresh.
    clearSession();
  }
  return { session, persisted };
}

export function saveSession(token, expiresAt) {
  return persistSession(token, expiresAt).session;
}

export function clearSession() {
  try {
    globalThis.sessionStorage?.removeItem(KEY);
  } catch { /* Ignore blocked or restricted browser storage. */ }
  removeLegacyToken();
}
