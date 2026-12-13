import ChatBox from "./components/ChatBox";

export default function App() {
  return (
    <main className="app-container">
      <header className="app-header">
        <h1>Smart FAQ</h1>
        <p className="app-subtitle">Intelligent question answering powered by AI</p>
      </header>
      <div className="view-container"><ChatBox /></div>
      <footer><a className="admin-entry-link" href="./admin/">Administrator sign in</a></footer>
    </main>
  );
}
