// Set the theme before the first paint. The Content-Security-Policy allows no inline script, so
// this is a file. It reads the choice the classic console stores (appearance.js there); the
// console's ui part keeps it current after that.
(() => {
  let mode = "system";
  try { mode = localStorage.getItem("agentflow.appearance"); } catch { /* Browser storage is optional. */ }
  if (mode !== "light" && mode !== "dark") mode = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = mode;
})();
