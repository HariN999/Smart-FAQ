import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AdminApp from "../src/AdminApp";
import "../src/index.css";
import { initTheme } from "../src/theme.js";

initTheme();

createRoot(document.getElementById("root")).render(<StrictMode><AdminApp /></StrictMode>);
