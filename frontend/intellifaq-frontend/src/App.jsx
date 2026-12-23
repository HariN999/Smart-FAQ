import { useMemo } from "react";
import ChatBox from "./components/ChatBox";
import ThemeControl from "./components/ThemeControl";

export default function App() {
  const projectId = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get("project_id")?.trim() || "";
    } catch {
      return "";
    }
  }, []);

  return (
    <main className="app-container">
      <header className="visitor-topbar">
        <div>
          <h1 className="wordmark">IntelliFAQ</h1>
          <p className="app-subtitle">
            {projectId
              ? "Find answers from administrator-approved, published FAQs for this project."
              : "Find answers from administrator-approved, published FAQs using semantic search."}
          </p>
        </div>
        <ThemeControl />
      </header>
      <div className="view-container">
        <ChatBox projectId={projectId} />
      </div>
      <footer className="visitor-footer">
        <a className="admin-entry-link" href="./admin/">Administrator sign in</a>
        {projectId && (
          <span className="visitor-project-meta">Project: <code>{projectId}</code></span>
        )}
      </footer>
    </main>
  );
}
