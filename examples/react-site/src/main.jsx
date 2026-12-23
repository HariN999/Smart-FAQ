import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const params = new URLSearchParams(location.search);
const origin = params.get("faqOrigin");
const project = params.get("project");

function FloatingFAQ({ origin, project }) {
  useEffect(() => {
    const script = document.createElement("script");
    script.src = origin + "/widget/loader.js";
    script.dataset.projectId = project;
    document.body.append(script);
    return () => { script.intellifaqUnmount?.(); script.remove(); };
  }, [origin, project]);
  return null;
}

function App() {
  const [page, setPage] = useState("help");
  const [revision, setRevision] = useState(0);
  return <main>
    <h1>Harbor Research Library</h1>
    <nav><button onClick={() => setPage("home")}>Home</button>
      <button onClick={() => setPage("help")}>Help</button></nav>
    {page === "help" ? <section>
      <h2>Library help</h2>
      <button onClick={() => setRevision(n => n + 1)}>Refresh view</button>
      <iframe title="Research FAQ" src={origin + "/widget/?project_id=" + encodeURIComponent(project)} />
      <FloatingFAQ key={revision} origin={origin} project={project} />
    </section> : <p>Welcome to the library.</p>}
  </main>;
}
if (origin && project) createRoot(document.getElementById("root")).render(<App />);
else document.getElementById("root").textContent = "Provide faqOrigin and project URL parameters.";
