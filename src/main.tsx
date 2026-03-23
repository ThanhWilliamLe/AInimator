import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installMockHandlers } from "@/lib/ipc/mock";
import "./index.css";

// Install mock IPC handlers only when running in browser (not inside Tauri).
// In Tauri dev mode, real IPC commands are available — mocks would intercept them.
const isTauri = "__TAURI_INTERNALS__" in window;
if (import.meta.env.DEV && !isTauri) {
  installMockHandlers();
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
