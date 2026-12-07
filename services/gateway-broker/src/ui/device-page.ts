import { AUTH_UI_STRINGS, buildI18nThemeScript, escapeHtml, type AuthUiKey, type UiLang } from "./i18n.ts";
import { BASE_CSS, FOUC_THEME_SCRIPT } from "./styles.ts";

export function renderDevicePage(opts: {
  lang: UiLang;
  cspNonce: string;
  csrfToken: string;
  initialUserCode?: string;
  emailPrefill?: string;
  error?: string;
}): string {
  const s = AUTH_UI_STRINGS[opts.lang];
  const errorBanner = opts.error
    ? `<div class="alert alert-error" role="alert">${escapeHtml(opts.error)}</div>`
    : "";

  const script =
    buildI18nThemeScript(opts.lang, [
      "brand",
      "subtitle_device",
      "user_code_label",
      "user_code_hint",
      "email_label",
      "password_label",
      "show_password",
      "hide_password",
      "approve_device",
      "deny_device",
      "internal_notice",
      "lang_toggle",
      "theme_toggle",
    ]) +
    `
document.addEventListener("DOMContentLoaded", function() {
  var codeEl = document.getElementById("user_code");
  if (codeEl) {
    codeEl.addEventListener("input", function() {
      var clean = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      codeEl.value = clean.length > 4 ? clean.slice(0, 4) + "-" + clean.slice(4) : clean;
    });
  }
});
`;

  return `<!doctype html>
<html lang="${opts.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <script nonce="${escapeHtml(opts.cspNonce)}">${FOUC_THEME_SCRIPT}</script>
  <title>${escapeHtml(s.open_device ?? "Device")} - ${escapeHtml(s.brand)}</title>
  <style nonce="${escapeHtml(opts.cspNonce)}">${BASE_CSS}</style>
</head>
<body>
  <header class="topbar">
    <div class="brand-wrap">
      <span class="brand-mark" aria-hidden="true">CV</span>
      <span data-i18n="brand">${escapeHtml(s.brand)}</span>
    </div>
    <div class="controls-row">
      <button type="button" id="lang-toggle-btn" class="btn-sm">${escapeHtml(s.lang_toggle)}</button>
      <button type="button" id="theme-toggle-btn" class="btn-sm" data-i18n="theme_toggle">${escapeHtml(s.theme_toggle)}</button>
    </div>
  </header>
  <main class="auth-shell">
    <section class="card">
      <h1 data-i18n="open_device">${escapeHtml(s.open_device)}</h1>
      <p class="muted" data-i18n="subtitle_device">${escapeHtml(s.subtitle_device)}</p>
      ${errorBanner}
      <form method="POST" action="/device/approve">
        <input type="hidden" name="csrf_token" value="${escapeHtml(opts.csrfToken)}">

        <div class="field">
          <label for="user_code" data-i18n="user_code_label">${escapeHtml(s.user_code_label)}</label>
          <input id="user_code" name="user_code" type="text" class="code-input" autocomplete="one-time-code" spellcheck="false" autocapitalize="characters" maxlength="9" placeholder="XXXX-XXXX" aria-describedby="user-code-help" required value="${escapeHtml(opts.initialUserCode ?? "")}">
          <span id="user-code-help" class="muted" style="font-size: 0.82rem;" data-i18n="user_code_hint">${escapeHtml(s.user_code_hint)}</span>
        </div>

        <div class="field">
          <label for="email" data-i18n="email_label">${escapeHtml(s.email_label)}</label>
          <input id="email" name="email" type="email" autocomplete="username" spellcheck="false" autocapitalize="none" enterkeyhint="next" required value="${escapeHtml(opts.emailPrefill ?? "")}">
        </div>

        <div class="field">
          <label for="password" data-i18n="password_label">${escapeHtml(s.password_label)}</label>
          <div class="input-row">
            <input id="password" name="password" type="password" autocomplete="current-password" enterkeyhint="done" required>
            <button type="button" id="toggle-password-btn" aria-pressed="false" data-i18n="show_password">${escapeHtml(s.show_password)}</button>
          </div>
        </div>

        <div class="btn-group">
          <button type="submit" name="action" value="approve" class="btn-primary" style="flex: 1;" data-i18n="approve_device">${escapeHtml(s.approve_device)}</button>
          <button type="submit" name="action" value="deny" class="btn-danger" data-i18n="deny_device">${escapeHtml(s.deny_device)}</button>
        </div>
      </form>
      <p class="muted" style="margin-top: 1rem; font-size: 0.82rem;" data-i18n="internal_notice">${escapeHtml(s.internal_notice)}</p>
    </section>
  </main>
  <script nonce="${escapeHtml(opts.cspNonce)}">${script}</script>
</body>
</html>`;
}

export function renderDeviceResultPage(opts: {
  lang: UiLang;
  cspNonce: string;
  approved: boolean;
  userCode: string;
  email: string;
}): string {
  const s = AUTH_UI_STRINGS[opts.lang];
  const titleKey: AuthUiKey = opts.approved ? "device_approved_title" : "device_denied_title";
  const bodyKey: AuthUiKey = opts.approved ? "device_approved_body" : "device_denied_body";
  const alertClass = opts.approved ? "alert-success" : "alert-error";

  const script = buildI18nThemeScript(opts.lang, [
    "brand",
    titleKey,
    bodyKey,
    "back_home",
    "lang_toggle",
    "theme_toggle",
  ]);

  return `<!doctype html>
<html lang="${opts.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <script nonce="${escapeHtml(opts.cspNonce)}">${FOUC_THEME_SCRIPT}</script>
  <title>${escapeHtml(s[titleKey] ?? "")} - ${escapeHtml(s.brand)}</title>
  <style nonce="${escapeHtml(opts.cspNonce)}">${BASE_CSS}</style>
</head>
<body>
  <header class="topbar">
    <div class="brand-wrap">
      <span class="brand-mark" aria-hidden="true">CV</span>
      <span data-i18n="brand">${escapeHtml(s.brand)}</span>
    </div>
    <div class="controls-row">
      <button type="button" id="lang-toggle-btn" class="btn-sm">${escapeHtml(s.lang_toggle)}</button>
      <button type="button" id="theme-toggle-btn" class="btn-sm" data-i18n="theme_toggle">${escapeHtml(s.theme_toggle)}</button>
    </div>
  </header>
  <main class="auth-shell">
    <section class="card">
      <h1 data-i18n="${titleKey}">${escapeHtml(s[titleKey] ?? "")}</h1>
      <div class="context-chip mono">${escapeHtml(opts.userCode)} · ${escapeHtml(opts.email)}</div>
      <div class="alert ${alertClass}" role="status" data-i18n="${bodyKey}">${escapeHtml(s[bodyKey] ?? "")}</div>
      <a href="/" class="btn" data-i18n="back_home">${escapeHtml(s.back_home)}</a>
    </section>
  </main>
  <script nonce="${escapeHtml(opts.cspNonce)}">${script}</script>
</body>
</html>`;
}
