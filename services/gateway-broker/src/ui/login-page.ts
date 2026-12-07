import type { ValidatedAuthorizeParams } from "../security/validators.ts";
import { AUTH_UI_STRINGS, buildI18nThemeScript, escapeHtml, type UiLang } from "./i18n.ts";
import { BASE_CSS, FOUC_THEME_SCRIPT } from "./styles.ts";

function renderShell(opts: {
  lang: UiLang;
  cspNonce: string;
  title: string;
  body: string;
  script?: string;
}): string {
  const s = AUTH_UI_STRINGS[opts.lang];
  return `<!doctype html>
<html lang="${opts.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <script nonce="${escapeHtml(opts.cspNonce)}">${FOUC_THEME_SCRIPT}</script>
  <title>${escapeHtml(opts.title)} - ${escapeHtml(s.brand)}</title>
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
    ${opts.body}
  </main>
  ${opts.script ? `<script nonce="${escapeHtml(opts.cspNonce)}">${opts.script}</script>` : ""}
</body>
</html>`;
}

export function renderLandingPage(opts: { lang: UiLang; cspNonce: string }): string {
  const s = AUTH_UI_STRINGS[opts.lang];
  const body = `
    <section class="card">
      <h1 data-i18n="brand">${escapeHtml(s.brand)}</h1>
      <p class="muted" data-i18n="subtitle_landing">${escapeHtml(s.subtitle_landing)}</p>
      <p data-i18n="landing_desc">${escapeHtml(s.landing_desc)}</p>
      <div class="btn-group" style="margin-top: 1.25rem;">
        <a href="/admin" class="btn btn-primary" data-i18n="open_admin">${escapeHtml(s.open_admin)}</a>
        <a href="/device" class="btn" data-i18n="open_device">${escapeHtml(s.open_device)}</a>
      </div>
      <p class="muted" style="margin-top: 1.25rem; font-size: 0.82rem;" data-i18n="internal_notice">${escapeHtml(s.internal_notice)}</p>
    </section>
  `;
  const script = buildI18nThemeScript(opts.lang, [
    "brand",
    "subtitle_landing",
    "landing_desc",
    "open_admin",
    "open_device",
    "internal_notice",
    "lang_toggle",
    "theme_toggle",
  ]);
  return renderShell({
    lang: opts.lang,
    cspNonce: opts.cspNonce,
    title: s.subtitle_landing ?? "Gateway",
    body,
    script,
  });
}

export function renderLoginPage(opts: {
  lang: UiLang;
  cspNonce: string;
  params: ValidatedAuthorizeParams;
  csrfToken: string;
  error?: string;
  emailPrefill?: string;
}): string {
  const s = AUTH_UI_STRINGS[opts.lang];
  const contextParts: string[] = [];
  if (opts.params.client_type) contextParts.push(opts.params.client_type);
  if (opts.params.device_id) contextParts.push(opts.params.device_id);
  const contextChip =
    contextParts.length > 0
      ? `<div class="context-chip"><span data-i18n="request_context">${escapeHtml(s.request_context)}</span>: <strong class="mono">${escapeHtml(contextParts.join(" / "))}</strong></div>`
      : "";

  const errorBanner = opts.error
    ? `<div class="alert alert-error" role="alert">${escapeHtml(opts.error)}</div>`
    : "";

  const body = `
    <section class="card">
      <h1 data-i18n="sign_in">${escapeHtml(s.sign_in)}</h1>
      <p class="muted" data-i18n="subtitle_auth">${escapeHtml(s.subtitle_auth)}</p>
      ${contextChip}
      ${errorBanner}
      <form method="POST" action="/oauth/login">
        <input type="hidden" name="csrf_token" value="${escapeHtml(opts.csrfToken)}">
        <input type="hidden" name="client_id" value="${escapeHtml(opts.params.client_id)}">
        <input type="hidden" name="response_type" value="${escapeHtml(opts.params.response_type)}">
        <input type="hidden" name="redirect_uri" value="${escapeHtml(opts.params.redirect_uri)}">
        <input type="hidden" name="code_challenge" value="${escapeHtml(opts.params.code_challenge)}">
        <input type="hidden" name="code_challenge_method" value="${escapeHtml(opts.params.code_challenge_method)}">
        <input type="hidden" name="state" value="${escapeHtml(opts.params.state)}">
        <input type="hidden" name="device_id" value="${escapeHtml(opts.params.device_id ?? "")}">
        <input type="hidden" name="client_type" value="${escapeHtml(opts.params.client_type ?? "")}">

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

        <button type="submit" class="btn-primary btn-block" data-i18n="sign_in">${escapeHtml(s.sign_in)}</button>
      </form>
      <p class="muted" style="margin-top: 1rem; font-size: 0.82rem;" data-i18n="internal_notice">${escapeHtml(s.internal_notice)}</p>
    </section>
  `;

  const script = buildI18nThemeScript(opts.lang, [
    "brand",
    "subtitle_auth",
    "email_label",
    "password_label",
    "show_password",
    "hide_password",
    "sign_in",
    "request_context",
    "internal_notice",
    "lang_toggle",
    "theme_toggle",
  ]);

  return renderShell({
    lang: opts.lang,
    cspNonce: opts.cspNonce,
    title: s.sign_in ?? "Sign In",
    body,
    script,
  });
}

export function renderOAuthErrorPage(opts: {
  lang: UiLang;
  cspNonce: string;
  message: string;
  code?: string;
}): string {
  const s = AUTH_UI_STRINGS[opts.lang];
  const body = `
    <section class="card">
      <h1 data-i18n="error_title">${escapeHtml(s.error_title)}</h1>
      ${opts.code ? `<div class="context-chip mono">${escapeHtml(opts.code)}</div>` : ""}
      <div class="alert alert-error" role="alert">${escapeHtml(opts.message)}</div>
      <a href="/" class="btn" data-i18n="back_home">${escapeHtml(s.back_home)}</a>
    </section>
  `;
  const script = buildI18nThemeScript(opts.lang, [
    "brand",
    "error_title",
    "back_home",
    "lang_toggle",
    "theme_toggle",
  ]);
  return renderShell({
    lang: opts.lang,
    cspNonce: opts.cspNonce,
    title: s.error_title ?? "Error",
    body,
    script,
  });
}
