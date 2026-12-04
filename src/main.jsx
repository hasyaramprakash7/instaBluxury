import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App.jsx";

document.documentElement.dataset.theme = "light";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// A lazily-loaded chunk from an older deploy can disappear after a new deploy: reload once to get the fresh app.
window.addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("bl_reloaded")) return;
  e.preventDefault();
  sessionStorage.setItem("bl_reloaded", "1");
  location.reload();
});
window.addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("bl_reloaded"), 10000));
