import { useCallback, useEffect, useState } from "react";
import { clearSession, readSession, saveSession } from "./api/adminSession";
import AdminLogin from "./components/AdminLogin";
import AdminPanel from "./components/AdminPanel";
import ThemeControl from "./components/ThemeControl";

export default function AdminApp() {
  const [session, setSession] = useState(() => readSession());
  const [sessionMessage, setSessionMessage] = useState("");

  const handleLogin = useCallback((nextToken, expiresAt) => {
    setSessionMessage("");
    setSession(saveSession(nextToken, expiresAt));
  }, []);

  const handleLogout = useCallback((message = "") => {
    clearSession();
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
    <div className={`admin-brand${session ? "" : " sign-in-brand"}`}>
      <div>
        <h1 className="wordmark">IntelliFAQ</h1>
        <p>Administration</p>
      </div>
    </div>
  );

  return (
    <main className={`app-container${session ? " admin-workspace" : ""}`}>
      {session ? <AdminPanel brand={brand} themeControl={<ThemeControl />} token={session.token} onLogout={handleLogout} /> : (
        <>
          <header className="sign-in-topbar">
            {brand}
            <ThemeControl />
          </header>
          <AdminLogin onLogin={handleLogin} sessionMessage={sessionMessage} onDismissSessionMessage={clearSessionMessage} />
        </>
      )}
    </main>
  );
}
