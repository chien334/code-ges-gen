import { parseCookies } from "../security/headers.ts";

export type UiLang = "en" | "vi";

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function resolveLang(req: Request): UiLang {
  const url = new URL(req.url);
  const qp = url.searchParams.get("lang");
  if (qp === "vi" || qp === "en") return qp;
  const cookies = parseCookies(req.headers.get("cookie"));
  const cookieLang = cookies.get("cv_lang");
  if (cookieLang === "vi" || cookieLang === "en") return cookieLang;
  return "en";
}

const EN_STRINGS = {
  brand: "CodeVista Gateway",
  subtitle_auth: "Sign in to authorize your CodeVista client",
  subtitle_device: "Enter the verification code shown in your terminal and sign in",
  subtitle_landing: "Internal AI Gateway & Credential Broker",
  landing_desc: "Manage internal users, teams, private upstream models, and masked audit logs.",
  open_admin: "Open Admin Console",
  open_device: "Authorize CLI Device",
  email_label: "Work Email",
  password_label: "Password",
  show_password: "Show",
  hide_password: "Hide",
  sign_in: "Sign In",
  signing_in: "Signing in...",
  user_code_label: "Device Code",
  user_code_hint: "8-character code displayed by CodeVista CLI (e.g. ABCD-EFGH)",
  approve_device: "Authorize Device",
  deny_device: "Deny Request",
  request_context: "Client request",
  device_approved_title: "Device Authorized",
  device_approved_body: "Your CodeVista CLI device is now authorized. You may close this tab and return to your terminal.",
  device_denied_title: "Authorization Denied",
  device_denied_body: "The device authorization request has been denied. You may close this tab.",
  error_title: "Authorization Error",
  back_home: "Back to Gateway Home",
  lang_toggle: "TIẾNG VIỆT",
  theme_toggle: "Theme",
  internal_notice: "Internal-only authentication. No external identity providers.",
};

export type AuthUiKey = keyof typeof EN_STRINGS;

const VI_STRINGS: Record<AuthUiKey, string> = {
  brand: "CodeVista Gateway",
  subtitle_auth: "Đăng nhập để cấp quyền cho ứng dụng CodeVista",
  subtitle_device: "Nhập mã xác thực hiển thị trên terminal và đăng nhập",
  subtitle_landing: "Cổng AI nội bộ & Quản lý xác thực",
  landing_desc: "Quản lý tài khoản nội bộ, nhóm, mô hình LLM nội bộ và nhật ký kiểm toán đã che bí mật.",
  open_admin: "Mở Trang Quản Trị",
  open_device: "Xác Thực Thiết Bị CLI",
  email_label: "Email nội bộ",
  password_label: "Mật khẩu",
  show_password: "Hiện",
  hide_password: "Ẩn",
  sign_in: "Đăng nhập",
  signing_in: "Đang đăng nhập...",
  user_code_label: "Mã thiết bị",
  user_code_hint: "Mã 8 ký tự hiển thị trên CodeVista CLI (VD: ABCD-EFGH)",
  approve_device: "Cấp Quyền Thiết Bị",
  deny_device: "Từ Chối",
  request_context: "Yêu cầu từ ứng dụng",
  device_approved_title: "Đã Cấp Quyền Thiết Bị",
  device_approved_body: "Thiết bị CodeVista CLI của bạn đã được xác thực. Bạn có thể đóng tab này và quay lại terminal.",
  device_denied_title: "Đã Từ Chối Yêu Cầu",
  device_denied_body: "Yêu cầu xác thực thiết bị đã bị từ chối. Bạn có thể đóng tab này.",
  error_title: "Lỗi Xác Thực",
  back_home: "Quay lại Trang Chủ",
  lang_toggle: "ENGLISH",
  theme_toggle: "Giao diện",
  internal_notice: "Xác thực hoàn toàn nội bộ. Không sử dụng nhà cung cấp danh tính bên ngoài.",
};

export const AUTH_UI_STRINGS: Record<UiLang, Record<AuthUiKey, string>> = {
  en: EN_STRINGS,
  vi: VI_STRINGS,
};

export function buildI18nThemeScript(lang: UiLang, dictSubsetKeys: AuthUiKey[]): string {
  const enSub: Record<string, string> = {};
  const viSub: Record<string, string> = {};
  for (const key of dictSubsetKeys) {
    enSub[key] = AUTH_UI_STRINGS.en[key] ?? "";
    viSub[key] = AUTH_UI_STRINGS.vi[key] ?? "";
  }
  const dictJson = JSON.stringify({ en: enSub, vi: viSub });

  return `
(function() {
  var DICT = ${dictJson};
  var currentLang = ${JSON.stringify(lang)};
  try {
    var savedLang = localStorage.getItem("cv_lang");
    if (savedLang === "en" || savedLang === "vi") currentLang = savedLang;
  } catch (e) {}

  function applyLang(lang) {
    currentLang = lang === "vi" ? "vi" : "en";
    document.documentElement.lang = currentLang;
    try {
      localStorage.setItem("cv_lang", currentLang);
      document.cookie = "cv_lang=" + currentLang + "; Path=/; SameSite=Lax; Max-Age=31536000";
    } catch (e) {}
    var d = DICT[currentLang] || DICT.en;
    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var k = el.getAttribute("data-i18n");
      if (k && d[k] !== undefined) el.textContent = d[k];
    }
    var toggleBtn = document.getElementById("lang-toggle-btn");
    if (toggleBtn && d.lang_toggle) toggleBtn.textContent = d.lang_toggle;
  }

  function nextTheme() {
    var meta = document.querySelector('meta[name="color-scheme"]');
    var cur = "light dark";
    try { cur = localStorage.getItem("color-scheme") || "light dark"; } catch (e) {}
    var isSysDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var renderedDark = cur === "dark" || (cur === "light dark" && isSysDark);
    var target = renderedDark ? "light" : "dark";
    var sysMatches = (target === "dark" && isSysDark) || (target === "light" && !isSysDark);
    if (sysMatches) {
      try { localStorage.removeItem("color-scheme"); } catch (e) {}
      if (meta) meta.setAttribute("content", "light dark");
    } else {
      try { localStorage.setItem("color-scheme", target); } catch (e) {}
      if (meta) meta.setAttribute("content", target);
    }
  }

  document.addEventListener("DOMContentLoaded", function() {
    applyLang(currentLang);
    var langBtn = document.getElementById("lang-toggle-btn");
    if (langBtn) {
      langBtn.addEventListener("click", function() {
        applyLang(currentLang === "en" ? "vi" : "en");
      });
    }
    var themeBtn = document.getElementById("theme-toggle-btn");
    if (themeBtn) {
      themeBtn.addEventListener("click", nextTheme);
    }
    var pwBtn = document.getElementById("toggle-password-btn");
    var pwInput = document.getElementById("password");
    if (pwBtn && pwInput) {
      pwBtn.addEventListener("click", function() {
        var showing = pwInput.type === "text";
        pwInput.type = showing ? "password" : "text";
        pwBtn.setAttribute("aria-pressed", showing ? "false" : "true");
        var d = DICT[currentLang] || DICT.en;
        pwBtn.textContent = showing ? (d.show_password || "Show") : (d.hide_password || "Hide");
      });
    }
  });
})();
`;
}
