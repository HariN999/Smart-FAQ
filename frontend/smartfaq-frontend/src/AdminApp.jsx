import { useCallback, useState } from "react";
import AdminLogin from "./components/AdminLogin";
import AdminPanel from "./components/AdminPanel";

export default function AdminApp() {
  const [token, setToken] = useState(localStorage.getItem("token"));
  const [sessionMessage, setSessionMessage] = useState("");

  const handleLogin = useCallback((nextToken) => {
    setSessionMessage("");
    setToken(nextToken);
  }, []);

  const handleLogout = useCallback((message = "") => {
    localStorage.removeItem("token");
    setSessionMessage(typeof message === "string" ? message : "");
    setToken(null);
  }, []);

  const clearSessionMessage = useCallback(() => {
    setSessionMessage("");
  }, []);

  return (
    <main className="app-container">
      <header><h1>Smart-FAQ administration</h1></header>
      {token ? <AdminPanel token={token} onLogout={handleLogout} /> : (
        <AdminLogin onLogin={handleLogin} sessionMessage={sessionMessage} onDismissSessionMessage={clearSessionMessage} />
      )}
    </main>
  );
}
