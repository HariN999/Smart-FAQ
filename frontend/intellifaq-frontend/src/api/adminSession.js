// Tab-scoped bearer session. Never persist tokens in localStorage.
const KEY = "intellifaq.adminSession";

export function readSession(now = Date.now()) {
  localStorage.removeItem("token"); // Remove sessions created by older versions.
  try {
    const session = JSON.parse(sessionStorage.getItem(KEY));
    if (typeof session?.token === "string" && session.token &&
        Number.isFinite(session.expiresAt) && session.expiresAt * 1000 > now) return session;
  } catch { /* Discard malformed storage. */ }
  clearSession();
  return null;
}

export function saveSession(token, expiresAt) {
  const session = { token, expiresAt };
  sessionStorage.setItem(KEY, JSON.stringify(session));
  return session;
}

export function clearSession() {
  sessionStorage.removeItem(KEY);
  localStorage.removeItem("token");
}
