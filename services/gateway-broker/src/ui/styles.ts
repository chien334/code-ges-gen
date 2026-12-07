export const BASE_CSS = `
:root {
  color-scheme: light dark;
  --bg: light-dark(#f4f6fb, #0b1020);
  --surface: light-dark(#ffffff, #12192d);
  --surface-alt: light-dark(#f0f4fa, #1a243f);
  --border: light-dark(#d8e0ef, #2a3656);
  --text: light-dark(#0f172a, #eef2ff);
  --text-muted: light-dark(#475569, #94a3b8);
  --primary: light-dark(#2563eb, #3b82f6);
  --primary-hover: light-dark(#1d4ed8, #60a5fa);
  --primary-text: #ffffff;
  --danger: light-dark(#dc2626, #ef4444);
  --danger-bg: light-dark(#fef2f2, #3b1219);
  --danger-border: light-dark(#fecaca, #7f1d1d);
  --success: light-dark(#059669, #10b981);
  --success-bg: light-dark(#ecfdf5, #064e3b);
  --warn: light-dark(#d97706, #f59e0b);
  --warn-bg: light-dark(#fffbeb, #451a03);
  --focus: light-dark(#2563eb, #60a5fa);
  --radius: 10px;
  --shadow: 0 10px 30px light-dark(rgba(15, 23, 42, 0.08), rgba(0, 0, 0, 0.45));
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

:root:has(> head > meta[name="color-scheme"][content="dark"]) {
  color-scheme: dark;
}
:root:has(> head > meta[name="color-scheme"][content="light"]) {
  color-scheme: light;
}

*, *::before, *::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
  min-height: 100vh;
}

a {
  color: var(--primary);
  text-decoration: none;
}
a:hover {
  text-decoration: underline;
}

:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.9rem 1.25rem;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.brand-wrap {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  font-weight: 700;
  font-size: 1.05rem;
  letter-spacing: -0.01em;
}

.brand-mark {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--primary);
  color: var(--primary-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 0.9rem;
}

.controls-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.auth-shell {
  min-height: calc(100vh - 64px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
}

.card {
  width: 100%;
  max-width: 440px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 1.75rem;
}

.card h1 {
  margin: 0 0 0.35rem;
  font-size: 1.35rem;
}

.muted {
  color: var(--text-muted);
  font-size: 0.92rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin-block-end: 1.1rem;
}

.field label {
  font-weight: 600;
  font-size: 0.9rem;
}

.input-row {
  display: flex;
  gap: 0.45rem;
  align-items: stretch;
}

input, select, textarea {
  font: inherit;
  font-size: max(1rem, 1em);
  padding: 0.62rem 0.78rem;
  min-height: 44px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--text);
  width: 100%;
}

input:user-invalid {
  border-color: var(--danger);
}

.code-input {
  font-family: var(--mono);
  font-size: 1.25rem;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  text-align: center;
  font-weight: 700;
}

button, .btn {
  font: inherit;
  font-weight: 600;
  font-size: 0.93rem;
  min-height: 42px;
  padding: 0.55rem 0.95rem;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  text-decoration: none;
}

button:hover, .btn:hover {
  filter: brightness(0.97);
  text-decoration: none;
}

button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn-primary {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--primary-text);
}
.btn-primary:hover {
  background: var(--primary-hover);
}

.btn-danger {
  background: var(--danger);
  border-color: var(--danger);
  color: #ffffff;
}

.btn-sm {
  min-height: 34px;
  padding: 0.3rem 0.65rem;
  font-size: 0.84rem;
}

.btn-block {
  width: 100%;
}

.btn-group {
  display: flex;
  gap: 0.65rem;
  flex-wrap: wrap;
}

.alert {
  padding: 0.75rem 0.9rem;
  border-radius: 8px;
  font-size: 0.9rem;
  margin-block-end: 1rem;
  border: 1px solid var(--border);
}

.alert-error {
  background: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger);
}

.alert-success {
  background: var(--success-bg);
  border-color: var(--success);
  color: var(--success);
}

.context-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  font-size: 0.82rem;
  color: var(--text-muted);
  margin-block-end: 1rem;
}

.badge {
  display: inline-block;
  padding: 0.16rem 0.55rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  border: 1px solid var(--border);
  background: var(--surface-alt);
}
.badge-ok {
  background: var(--success-bg);
  color: var(--success);
  border-color: var(--success);
}
.badge-bad {
  background: var(--danger-bg);
  color: var(--danger);
  border-color: var(--danger-border);
}
.badge-warn {
  background: var(--warn-bg);
  color: var(--warn);
  border-color: var(--warn);
}

.admin-main {
  max-width: 1360px;
  margin: 0 auto;
  padding: 1.25rem;
}

.tabs {
  display: flex;
  gap: 0.4rem;
  border-bottom: 1px solid var(--border);
  padding-bottom: 0.65rem;
  margin-bottom: 1.25rem;
  flex-wrap: wrap;
}

.tab-btn[aria-selected="true"] {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--primary-text);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.9rem;
  margin-bottom: 1.25rem;
}

.stat-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem 1.1rem;
}

.stat-label {
  font-size: 0.82rem;
  color: var(--text-muted);
  margin-bottom: 0.3rem;
}

.stat-val {
  font-size: 1.55rem;
  font-weight: 700;
}

.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.15rem;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1rem;
  flex-wrap: wrap;
}

.filters-bar {
  display: flex;
  gap: 0.6rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
  align-items: flex-end;
}

.filters-bar .field {
  margin-block-end: 0;
  min-width: 150px;
  flex: 1 1 160px;
}

.table-wrapper {
  overflow: auto;
  max-inline-size: 100%;
  max-block-size: 65vh;
  border: 1px solid var(--border);
  border-radius: 8px;
}

table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.88rem;
}

thead {
  position: sticky;
  inset-block-start: 0;
  z-index: 1;
  background: var(--surface-alt);
}

th, td {
  text-align: left;
  padding: 0.62rem 0.75rem;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}

th {
  font-weight: 600;
  white-space: nowrap;
}

.mono {
  font-family: var(--mono);
  font-size: 0.83rem;
}

.json-view {
  font-family: var(--mono);
  font-size: 0.82rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.85rem;
  overflow: auto;
  max-height: 360px;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0.4rem 0 0;
}

dialog {
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 1.35rem;
  width: min(560px, 94vw);
  max-height: 90vh;
  overflow: auto;
}

dialog::backdrop {
  background: rgba(2, 6, 23, 0.65);
}

.hidden {
  display: none !important;
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: 0.85rem;
  flex-wrap: wrap;
}
`;

export const FOUC_THEME_SCRIPT = `
try {
  var m = document.querySelector('meta[name="color-scheme"]');
  var v = localStorage.getItem("color-scheme");
  if (m && (v === "light" || v === "dark")) m.setAttribute("content", v);
} catch (e) {}
`;
