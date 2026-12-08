import { useCallback, useState } from "react";
import ChatBox from "./components/ChatBox";
import AdminLogin from "./components/AdminLogin";
import AdminPanel from "./components/AdminPanel";

function App() {
  const [token, setToken] = useState(localStorage.getItem("token"));
  const [sessionMessage, setSessionMessage] = useState("");
  const [view, setView] = useState("chat");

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

  const switchView = useCallback((nextView) => {
    if (nextView !== "admin") setSessionMessage("");
    setView(nextView);
  }, []);

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>Smart FAQ</h1>
        <p className="app-subtitle">
          Intelligent question answering powered by AI
        </p>
      </header>

      <div className="mode-switch">
        <button
          className={`button ${view === "chat" ? "active-mode" : ""}`}
          onClick={() => switchView("chat")}
          aria-label="Switch to user mode"
        >
          💬 User Mode
        </button>

        <button
          className={`button ${view === "admin" ? "active-mode" : ""}`}
          onClick={() => switchView("admin")}
          aria-label="Switch to admin mode"
        >
          ⚙️ Admin Mode
        </button>
      </div>

      <div className="view-container">
        {view === "chat" && <ChatBox />}

        {view === "admin" && (
          <>
            {!token ? (
              <AdminLogin
                onLogin={handleLogin}
                sessionMessage={sessionMessage}
                onDismissSessionMessage={clearSessionMessage}
              />
            ) : (
              <AdminPanel token={token} onLogout={handleLogout} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default App;