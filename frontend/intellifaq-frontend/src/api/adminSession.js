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

export function saveSession(token, expiresAt) {
  const session = { token, expiresAt };
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify(session));
  } catch { /* Continue with in-memory session when storage is unavailable. */ }
  return session;
}

export function clearSession() {
  try {
    globalThis.sessionStorage?.removeItem(KEY);
  } catch { /* Ignore blocked or restricted browser storage. */ }
  removeLegacyToken();
}
