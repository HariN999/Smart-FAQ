import { useCallback, useEffect, useState } from "react";
import { clearSession, persistSession, readSession } from "./api/adminSession";
import AdminLogin from "./components/AdminLogin";
import AdminPanel from "./components/AdminPanel";
import ThemeControl from "./components/ThemeControl";

const STORAGE_WARNING = "Browser storage is unavailable. Your session will end if you refresh or close this page.";

export default function AdminApp() {
  const [session, setSession] = useState(() => readSession());
  const [sessionPersisted, setSessionPersisted] = useState(true);
  const [sessionMessage, setSessionMessage] = useState("");

  const handleLogin = useCallback((nextToken, expiresAt) => {
    setSessionMessage("");
    const result = persistSession(nextToken, expiresAt);
    setSessionPersisted(result.persisted);
    setSession(result.session);
  }, []);

  const handleLogout = useCallback((message = "") => {
    clearSession();
    setSessionPersisted(true);
    setSessionMessage(typeof message === "string" ? message : "");
    setSession(null);
  }, []);

  useEffect(() => {
    if (!session) return;
    const remaining = session.expiresAt * 1000 - Date.now();
    const timer = setTimeout(() => handleLogout("Your session expired. Please sign in again."), Math.max(0, remaining));
    const checkExpiry = () => {
      if (Date.now() >= session.expiresAt * 1000) handleLogout("Your session expired. Please sign in again.");
    };
    window.addEventListener("focus", checkExpiry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", checkExpiry);
    };
  }, [session, handleLogout]);

  const clearSessionMessage = useCallback(() => {
    setSessionMessage("");
  }, []);

  const brand = (
    <div className="admin-brand">
      <h1 className="wordmark">IntelliFAQ</h1>
      <span className="admin-brand-sub">Admin</span>
    </div>
  );

  return (
    <div className={session ? "adm-app" : "adm-auth-shell"}>
      {session ? (
        <AdminPanel
          brand={brand}
          themeControl={<ThemeControl />}
          token={session.token}
          onLogout={handleLogout}
          sessionWarning={sessionPersisted ? "" : STORAGE_WARNING}
        />
      ) : (
        <>
          <header className="adm-auth-topbar">
            {brand}
            <ThemeControl />
          </header>
          <main className="adm-auth-main">
            <AdminLogin onLogin={handleLogin} sessionMessage={sessionMessage} onDismissSessionMessage={clearSessionMessage} />
          </main>
        </>
      )}
    </div>
  );
}
