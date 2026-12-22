import ChatBox from "./components/ChatBox";

export default function App() {
  return (
    <main className="app-container">
      <header className="app-header">
        <h1>IntelliFAQ</h1>
        <p className="app-subtitle">Find answers from administrator-approved, published FAQs using semantic search.</p>
      </header>
      <div className="view-container"><ChatBox /></div>
      <footer><a className="admin-entry-link" href="./admin/">Administrator sign in</a></footer>
    </main>
  );
}
