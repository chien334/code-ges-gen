export const BASE_CSS = `
:root {
  color-scheme: light dark;
  --bg: light-dark(#f5f7f9, #0b121b);
  --surface: light-dark(#ffffff, #111b27);
  --surface-alt: light-dark(#eef2f6, #172333);
  --surface-hover: light-dark(#e5ecf2, #1d2c40);
  --border: light-dark(#d7e0ea, #253549);
  --border-strong: light-dark(#b9c8d8, #354b66);
  --text: light-dark(#0f172a, #edf2f7);
  --text-muted: light-dark(#4b5c73, #8fa3bc);
  --primary: light-dark(#0f766e, #14b8a6);
  --primary-hover: light-dark(#115e59, #2dd4bf);
  --primary-soft: light-dark(#e6f6f4, #102d2f);
  --primary-text: light-dark(#ffffff, #04201e);
  --accent: light-dark(#4338ca, #818cf8);
  --accent-soft: light-dark(#eef2ff, #1e2348);
  --danger: light-dark(#dc2626, #f87171);
  --danger-bg: light-dark(#fef2f2, #38151d);
  --danger-border: light-dark(#fecaca, #7f1d1d);
  --success: light-dark(#059669, #34d399);
  --success-bg: light-dark(#ecfdf5, #093529);
  --warn: light-dark(#d97706, #fbbf24);
  --warn-bg: light-dark(#fffbeb, #3d2809);
  --focus: light-dark(#0f766e, #2dd4bf);
  --radius: 12px;
  --radius-sm: 8px;
  --shadow: 0 10px 28px light-dark(rgba(15, 23, 42, 0.07), rgba(0, 0, 0, 0.45));
  --shadow-sm: 0 1px 3px light-dark(rgba(15, 23, 42, 0.05), rgba(0, 0, 0, 0.3));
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
  -webkit-font-smoothing: antialiased;
}

a {
  color: var(--primary);
  text-decoration: none;
}
a:hover {
  text-decoration: underline;
}

:focus-visible {
  outline: 2.5px solid var(--focus);
  outline-offset: 2px;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.85rem 1.25rem;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.brand-wrap {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  font-weight: 700;
  font-size: 1.02rem;
  letter-spacing: -0.015em;
}

.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: linear-gradient(135deg, var(--primary), var(--accent));
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 0.86rem;
  letter-spacing: -0.02em;
  flex-shrink: 0;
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
  padding: 1.85rem;
}

.card h1 {
  margin: 0 0 0.35rem;
  font-size: 1.35rem;
  letter-spacing: -0.02em;
}

.muted {
  color: var(--text-muted);
  font-size: 0.88rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.32rem;
  margin-block-end: 1rem;
}

.field label {
  font-weight: 600;
  font-size: 0.86rem;
  color: var(--text);
}

.field-hint {
  font-size: 0.78rem;
  color: var(--text-muted);
}

.field-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.input-row {
  display: flex;
  gap: 0.45rem;
  align-items: stretch;
}

input, select, textarea {
  font: inherit;
  font-size: 0.94rem;
  padding: 0.56rem 0.76rem;
  min-height: 40px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--text);
  width: 100%;
  transition: border-color 120ms ease, background-color 120ms ease;
}

textarea {
  min-height: 76px;
  resize: vertical;
}

input:hover, select:hover, textarea:hover {
  border-color: var(--border-strong);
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
  font-size: 0.88rem;
  min-height: 38px;
  padding: 0.48rem 0.9rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.42rem;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

button:hover, .btn:hover {
  background: var(--surface-alt);
  border-color: var(--border-strong);
  text-decoration: none;
}

button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-primary {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--primary-text);
}
.btn-primary:hover {
  background: var(--primary-hover);
  border-color: var(--primary-hover);
  color: var(--primary-text);
}

.btn-danger {
  background: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger);
}
.btn-danger:hover {
  background: var(--danger);
  border-color: var(--danger);
  color: #ffffff;
}

.btn-ghost {
  background: transparent;
  border-color: transparent;
}
.btn-ghost:hover {
  background: var(--surface-alt);
  border-color: var(--border);
}

.btn-sm {
  min-height: 32px;
  padding: 0.28rem 0.62rem;
  font-size: 0.81rem;
}

.btn-block {
  width: 100%;
}

.btn-group {
  display: flex;
  gap: 0.45rem;
  flex-wrap: wrap;
  align-items: center;
}

.alert {
  padding: 0.72rem 0.92rem;
  border-radius: var(--radius-sm);
  font-size: 0.88rem;
  margin-block-end: 1rem;
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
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

.alert-info {
  background: var(--primary-soft);
  border-color: var(--primary);
  color: var(--text);
}

.alert-warn {
  background: var(--warn-bg);
  border-color: var(--warn);
  color: var(--text);
}

.context-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.28rem 0.65rem;
  border-radius: 999px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  font-size: 0.8rem;
  color: var(--text-muted);
  margin-block-end: 1rem;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.14rem 0.54rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--text);
  line-height: 1.4;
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
.badge-primary {
  background: var(--primary-soft);
  color: var(--primary);
  border-color: var(--primary);
}
.badge-accent {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}

.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  padding: 1.15rem 1.25rem;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.95rem;
  flex-wrap: wrap;
}

.panel-title {
  margin: 0;
  font-size: 1.04rem;
  font-weight: 700;
  letter-spacing: -0.015em;
}

.panel-sub {
  margin: 0.15rem 0 0;
  font-size: 0.82rem;
  color: var(--text-muted);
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
  min-width: 145px;
  flex: 1 1 155px;
}

.table-wrapper {
  overflow: auto;
  max-inline-size: 100%;
  max-block-size: 62vh;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.86rem;
}

thead {
  position: sticky;
  inset-block-start: 0;
  z-index: 1;
  background: var(--surface-alt);
}

th, td {
  text-align: left;
  padding: 0.62rem 0.78rem;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}

tbody tr:last-child td {
  border-bottom: none;
}

tbody tr:hover td {
  background: var(--surface-alt);
}

th {
  font-weight: 600;
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-muted);
  white-space: nowrap;
}

.num {
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.mono {
  font-family: var(--mono);
  font-size: 0.81rem;
  font-variant-numeric: tabular-nums;
}

.json-view {
  font-family: var(--mono);
  font-size: 0.8rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 0.85rem;
  overflow: auto;
  max-height: 320px;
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
  padding: 1.4rem;
  width: min(580px, 94vw);
  max-height: 90vh;
  overflow: auto;
}

dialog:modal {
  overscroll-behavior: contain;
}

dialog::backdrop {
  background: rgba(6, 12, 22, 0.6);
  backdrop-filter: blur(2px);
  overscroll-behavior: contain;
}

.dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-bottom: 0.85rem;
  margin-bottom: 1rem;
  border-bottom: 1px solid var(--border);
}

.dialog-title {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
  letter-spacing: -0.015em;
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

export const ADMIN_CSS = `
.console-shell {
  display: grid;
  grid-template-columns: 252px minmax(0, 1fr);
  min-height: 100vh;
}

.sidebar {
  background: var(--surface);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-y: auto;
}

.sidebar-brand {
  display: flex;
  align-items: center;
  gap: 0.72rem;
  padding: 1.1rem 1.15rem;
  border-bottom: 1px solid var(--border);
}

.sidebar-brand-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.sidebar-brand-name {
  font-weight: 800;
  font-size: 0.98rem;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.sidebar-brand-role {
  font-size: 0.73rem;
  color: var(--text-muted);
  margin-top: 0.1rem;
}

.sidebar-nav {
  flex: 1;
  padding: 0.85rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}

.nav-group {
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
}

.nav-group-label {
  font-size: 0.69rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
  padding: 0 0.62rem 0.25rem;
}

.nav-item {
  width: 100%;
  justify-content: flex-start;
  background: transparent;
  border: 1px solid transparent;
  color: var(--text-muted);
  font-weight: 500;
  font-size: 0.88rem;
  min-height: 38px;
  padding: 0.45rem 0.68rem;
  border-radius: var(--radius-sm);
}

.nav-item:hover {
  background: var(--surface-alt);
  border-color: transparent;
  color: var(--text);
}

.nav-item[aria-current="page"] {
  background: var(--primary-soft);
  border-color: transparent;
  color: var(--primary);
  font-weight: 700;
}

.nav-item-label {
  flex: 1;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-count {
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  padding: 0.08rem 0.44rem;
  border-radius: 999px;
  background: var(--surface-alt);
  color: var(--text-muted);
}

.nav-item[aria-current="page"] .nav-count {
  background: var(--primary);
  color: var(--primary-text);
}

.nav-icon {
  width: 17px;
  height: 17px;
  flex-shrink: 0;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.sidebar-footer {
  padding: 0.85rem 0.85rem 1rem;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.user-tile {
  display: flex;
  align-items: center;
  gap: 0.62rem;
  padding: 0.45rem 0.5rem;
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
}

.avatar {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  background: var(--primary-soft);
  color: var(--primary);
  border: 1px solid var(--border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.76rem;
  font-weight: 800;
  flex-shrink: 0;
  letter-spacing: 0.02em;
}

.avatar-accent {
  background: var(--accent-soft);
  color: var(--accent);
}

.user-tile-info {
  min-width: 0;
  flex: 1;
}

.user-tile-name {
  font-size: 0.83rem;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user-tile-email {
  font-size: 0.72rem;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.console-content {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.console-header {
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  padding: 0.72rem 1.45rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  flex-wrap: wrap;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  min-width: 0;
}

.header-title {
  margin: 0;
  font-size: 1.12rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.mobile-menu-btn {
  display: none;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 0.48rem;
  flex-wrap: wrap;
}

.period-pills {
  display: inline-flex;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 2px;
  gap: 2px;
}

.period-pill {
  min-height: 28px;
  padding: 0.16rem 0.56rem;
  font-size: 0.78rem;
  font-weight: 600;
  border: none;
  background: transparent;
  color: var(--text-muted);
  border-radius: 6px;
}

.period-pill:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.period-pill[aria-pressed="true"] {
  background: var(--surface);
  color: var(--primary);
  box-shadow: var(--shadow-sm);
}

.health-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.36rem;
  font-size: 0.76rem;
  font-weight: 600;
  padding: 0.24rem 0.6rem;
  border-radius: 999px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  color: var(--text-muted);
}

.health-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--warn);
}
.health-dot-ok {
  background: var(--success);
}

.console-main {
  padding: 1.35rem 1.45rem 2.25rem;
  max-width: 1440px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
  gap: 0.9rem;
}

.kpi-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  padding: 1rem 1.15rem;
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
}

.kpi-card-primary {
  border-top: 3px solid var(--primary);
}

.kpi-label {
  font-size: 0.77rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.kpi-value {
  font-size: 1.62rem;
  font-weight: 800;
  letter-spacing: -0.025em;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.kpi-sub {
  font-size: 0.8rem;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.charts-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

.chart-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  padding: 1.15rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  min-width: 0;
}

.chart-svg {
  width: 100%;
  height: auto;
  display: block;
}

.chart-axis-text {
  font-size: 11px;
  fill: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.chart-grid-line {
  stroke: var(--border);
  stroke-dasharray: 3 3;
  stroke-width: 1;
}

.chart-bar-primary {
  fill: var(--primary);
  transition: opacity 120ms ease;
}
.chart-bar-primary:hover {
  opacity: 0.82;
}

.chart-bar-accent {
  fill: var(--accent);
  transition: opacity 120ms ease;
}
.chart-bar-accent:hover {
  opacity: 0.82;
}

.chart-bar-track {
  fill: var(--surface-alt);
}

.chart-bar-ok {
  fill: var(--primary);
}
.chart-bar-warn {
  fill: var(--warn);
}
.chart-bar-bad {
  fill: var(--danger);
}

.bar-list {
  display: flex;
  flex-direction: column;
  gap: 0.72rem;
}

.bar-row {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.52rem 0.65rem;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: transparent;
  width: 100%;
  text-align: left;
}

.bar-row-clickable {
  cursor: pointer;
}
.bar-row-clickable:hover {
  background: var(--surface-alt);
  border-color: var(--border);
}

.bar-row-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.65rem;
  width: 100%;
}

.bar-row-name {
  font-weight: 700;
  font-size: 0.88rem;
  color: var(--text);
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
}

.bar-row-meta {
  font-size: 0.78rem;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.progress-svg {
  width: 100%;
  height: 8px;
  display: block;
}

.mini-share-wrap {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 105px;
}

.mini-share-svg {
  width: 56px;
  height: 7px;
  flex-shrink: 0;
}

.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 1rem;
}

.project-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  padding: 1.15rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.88rem;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}

.project-card:hover {
  border-color: var(--primary);
  box-shadow: var(--shadow);
}

.project-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.65rem;
}

.project-code {
  font-family: var(--mono);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.14rem 0.46rem;
  border-radius: 6px;
  background: var(--primary-soft);
  color: var(--primary);
  letter-spacing: 0.04em;
}

.project-name {
  margin: 0.32rem 0 0;
  font-size: 1.06rem;
  font-weight: 800;
  letter-spacing: -0.015em;
}

.project-desc {
  margin: 0.2rem 0 0;
  font-size: 0.82rem;
  color: var(--text-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.owner-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.52rem 0.68rem;
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
}

.owner-left {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
}

.owner-meta {
  min-width: 0;
}

.owner-label {
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
  font-weight: 700;
}

.owner-name {
  font-size: 0.84rem;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.budget-block {
  display: flex;
  flex-direction: column;
  gap: 0.36rem;
}

.budget-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.budget-spend {
  font-size: 1.28rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

.budget-cap {
  font-size: 0.79rem;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.mini-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.45rem;
  padding-top: 0.68rem;
  border-top: 1px solid var(--border);
}

.mini-metric {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.mini-metric-label {
  font-size: 0.69rem;
  color: var(--text-muted);
}

.mini-metric-val {
  font-size: 0.84rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.project-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-top: auto;
}

.detail-hero {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  padding: 1.25rem 1.35rem;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.detail-hero-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.detail-title-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  flex-wrap: wrap;
  margin-top: 0.45rem;
}

.detail-title {
  margin: 0;
  font-size: 1.38rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.member-cell {
  display: flex;
  align-items: center;
  gap: 0.58rem;
}

.member-name-row {
  display: flex;
  align-items: center;
  gap: 0.36rem;
  flex-wrap: wrap;
  font-weight: 600;
}

.member-email {
  font-size: 0.77rem;
  color: var(--text-muted);
}

.sub-tabs {
  display: inline-flex;
  gap: 0.25rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  padding: 3px;
  border-radius: var(--radius-sm);
}

.sub-tab {
  min-height: 30px;
  padding: 0.2rem 0.72rem;
  font-size: 0.82rem;
  border: none;
  background: transparent;
  color: var(--text-muted);
  border-radius: 6px;
}

.sub-tab[aria-selected="true"] {
  background: var(--surface);
  color: var(--primary);
  font-weight: 700;
  box-shadow: var(--shadow-sm);
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.search-input {
  max-width: 300px;
  min-height: 36px;
}

.empty-state {
  padding: 2.25rem 1.25rem;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.65rem;
  color: var(--text-muted);
}

.empty-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text);
}

.checkbox-list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  max-height: 180px;
  overflow-y: auto;
  padding: 0.55rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  font-size: 0.86rem;
  font-weight: 500;
  cursor: pointer;
}

.checkbox-row input[type="checkbox"] {
  width: 16px;
  height: 16px;
  min-height: 16px;
  margin: 0;
  flex-shrink: 0;
}

.spacer-top {
  margin-top: 0.85rem;
}

.spacer-bottom {
  margin-bottom: 0.75rem;
}

.stack-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  flex-wrap: wrap;
}

.stack-row-grow {
  flex: 1 1 180px;
}

.drawer-dialog {
  margin: 0;
  padding: 0;
  width: min(290px, 84vw);
  max-width: 290px;
  height: 100dvh;
  max-height: 100dvh;
  border-radius: 0;
  border: none;
  border-right: 1px solid var(--border);
}

.drawer-dialog .sidebar {
  position: static;
  height: 100%;
  border-right: none;
}

.login-brand-head {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  margin-bottom: 1.1rem;
}

.login-role-note {
  margin-top: 1rem;
  padding: 0.65rem 0.78rem;
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  border: 1px solid var(--border);
  font-size: 0.8rem;
  color: var(--text-muted);
}

@media (max-width: 1040px) {
  .charts-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 960px) {
  .console-shell {
    grid-template-columns: 1fr;
  }
  .console-shell > .sidebar {
    display: none;
  }
  .mobile-menu-btn {
    display: inline-flex;
  }
  .console-header {
    padding: 0.65rem 0.95rem;
  }
  .console-main {
    padding: 1rem 0.95rem 2rem;
  }
  .field-grid-2 {
    grid-template-columns: 1fr;
  }
}
`;

export const FOUC_THEME_SCRIPT = `
try {
  var m = document.querySelector('meta[name="color-scheme"]');
  var v = localStorage.getItem("color-scheme");
  if (m && (v === "light" || v === "dark")) m.setAttribute("content", v);
} catch (e) {}
`;
