import ChatBox from "./components/ChatBox";
import ThemeControl from "./components/ThemeControl";

export default function App() {
  return (
    <main className="app-container">
      <header className="visitor-topbar">
        <div>
          <h1 className="wordmark">IntelliFAQ</h1>
          <p className="app-subtitle">Find answers from administrator-approved, published FAQs using semantic search.</p>
        </div>
        <ThemeControl />
      </header>
      <div className="view-container"><ChatBox /></div>
      <footer><a className="admin-entry-link" href="./admin/">Administrator sign in</a></footer>
    </main>
  );
}
