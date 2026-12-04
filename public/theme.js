const KEY = "estiasi-theme";
const root = document.documentElement;
const toggle = document.getElementById("theme-toggle");

function applyTheme(theme) {
  const selected = theme === "dark" ? "dark" : "light";

  root.dataset.theme = selected;

  if (toggle) {
    toggle.textContent = selected === "dark" ? "☀ Light" : "☾ Dark";
    toggle.setAttribute(
      "aria-label",
      selected === "dark"
        ? "Switch to light theme"
        : "Switch to dark theme"
    );
  }
}

let savedTheme = "light";

try {
  savedTheme = localStorage.getItem(KEY) || "light";
} catch {
  savedTheme = "light";
}

applyTheme(savedTheme);

toggle?.addEventListener("click", () => {
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);

  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Theme still works for this page session.
  }
});
