import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AdminApp from "../src/AdminApp";
import "../src/index.css";

createRoot(document.getElementById("root")).render(<StrictMode><AdminApp /></StrictMode>);
