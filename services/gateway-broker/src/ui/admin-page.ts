import { escapeHtml, type UiLang } from "./i18n.ts";
import { BASE_CSS, FOUC_THEME_SCRIPT } from "./styles.ts";

export function renderAdminPage(opts: { lang: UiLang; cspNonce: string }): string {
  const adminScript = `
(function() {
  var LANG = ${JSON.stringify(opts.lang)};
  try {
    var saved = localStorage.getItem("cv_lang");
    if (saved === "en" || saved === "vi") LANG = saved;
  } catch (e) {}

  var I18N = {
    en: {
      brand: "CodeVista Admin Console",
      sign_in_title: "Admin Sign In",
      sign_in_sub: "Sign in with an active administrator account",
      email: "Email",
      password: "Password",
      sign_in: "Sign In",
      sign_out: "Sign Out",
      refresh: "Refresh",
      lang_btn: "TIẾNG VIỆT",
      theme_btn: "Theme",
      tab_overview: "Overview",
      tab_users: "Users",
      tab_teams: "Teams",
      tab_sessions: "Active Sessions / Keys",
      tab_models: "AI Router / Models",
      tab_audit: "Masked I/O Audit Logs",
      tab_events: "Admin Events",
      litellm_health: "LiteLLM Gateway",
      users_total: "Total Users",
      users_active_sub: "active / disabled",
      active_sessions: "Active Sessions / Keys",
      teams_count: "Teams",
      req_24h: "Requests (24h)",
      tokens_24h: "Tokens (24h)",
      cost_24h: "Cost USD (24h)",
      masked_24h: "Secrets Masked (24h)",
      req_7d: "Requests (7d)",
      tokens_7d: "Tokens (7d)",
      cost_7d: "Cost USD (7d)",
      masked_7d: "Secrets Masked (7d)",
      create_user: "Create User",
      edit: "Edit",
      reset_pw: "Reset PW",
      revoke_all: "Revoke All",
      revoke: "Revoke",
      delete: "Delete",
      create_team: "Create Team",
      add_model: "Add Model / Key",
      discover_models: "Discover /models",
      pool_banner: "Multi-user key pool: add multiple API keys under the same Model Name for automatic rotation, retries & 429 cooldown (LiteLLM router). For subscription OAuth accounts, connect 9Router at http://9router:20128/v1.",
      pool_badge: "keys in pool",
      apply: "Apply",
      reset: "Reset",
      prev: "Previous",
      next: "Next",
      close: "Close",
      save: "Save",
      cancel: "Cancel",
      active_only: "Active only",
      all: "All",
      inspect: "Inspect JSON",
      langfuse: "Open in Langfuse",
      no_data: "No records found",
      col_email: "Email",
      col_name: "Name",
      col_role: "Role",
      col_status: "Status",
      col_team: "Team",
      col_models: "Allowed Models",
      col_budget: "Budget ($)",
      col_limits: "RPM / TPM",
      col_actions: "Actions",
      col_prefix: "Key Prefix",
      col_alias: "Alias",
      col_device: "Device / Client",
      col_expires: "Expires",
      col_model_name: "Model Name",
      col_upstream: "LiteLLM Target",
      col_api_base: "API Base URL",
      col_time: "Timestamp",
      col_user: "User",
      col_tokens: "Tokens",
      col_cost: "Cost ($)",
      col_latency: "Latency",
      col_masked: "Masked Secrets",
      col_trace: "Trace",
      col_actor: "Actor",
      col_action: "Action",
      col_target: "Target",
      col_details: "Details",
      model_hint: "Allows private RFC1918 IPs, loopback, Docker services (ollama, vllm, 9router, mock-llm), *.local/*.internal/*.lan, plus HTTPS hosts allowlisted via ALLOWED_UPSTREAM_HOSTS.",
      confirm_revoke_user: "Revoke all active refresh tokens and virtual keys for this user across all devices?",
      confirm_revoke_session: "Revoke this active session and its virtual key?",
      confirm_delete_model: "Delete this model from LiteLLM?"
    },
    vi: {
      brand: "Bảng Quản Trị CodeVista",
      sign_in_title: "Đăng Nhập Quản Trị",
      sign_in_sub: "Đăng nhập bằng tài khoản quản trị viên đang hoạt động",
      email: "Email",
      password: "Mật khẩu",
      sign_in: "Đăng nhập",
      sign_out: "Đăng xuất",
      refresh: "Làm mới",
      lang_btn: "ENGLISH",
      theme_btn: "Giao diện",
      tab_overview: "Tổng quan",
      tab_users: "Người dùng",
      tab_teams: "Nhóm",
      tab_sessions: "Phiên / Khóa hoạt động",
      tab_models: "AI Router / Mô hình",
      tab_audit: "Nhật ký I/O đã che",
      tab_events: "Sự kiện quản trị",
      litellm_health: "Cổng LiteLLM",
      users_total: "Tổng người dùng",
      users_active_sub: "hoạt động / vô hiệu",
      active_sessions: "Phiên / Khóa hoạt động",
      teams_count: "Số nhóm",
      req_24h: "Yêu cầu (24g)",
      tokens_24h: "Token (24g)",
      cost_24h: "Chi phí USD (24g)",
      masked_24h: "Bí mật đã che (24g)",
      req_7d: "Yêu cầu (7 ngày)",
      tokens_7d: "Token (7 ngày)",
      cost_7d: "Chi phí USD (7 ngày)",
      masked_7d: "Bí mật đã che (7 ngày)",
      create_user: "Tạo người dùng",
      edit: "Sửa",
      reset_pw: "Đặt lại MK",
      revoke_all: "Thu hồi tất cả",
      revoke: "Thu hồi",
      delete: "Xóa",
      create_team: "Tạo nhóm",
      add_model: "Thêm mô hình / Key",
      discover_models: "Quét danh sách /models",
      pool_banner: "Chia tải nhiều người dùng (kiểu 9Router): thêm nhiều API key cùng một Tên mô hình để tự xoay vòng, retry & cooldown khi 429. Hoặc nối 9Router nội bộ tại http://9router:20128/v1.",
      pool_badge: "key trong pool",
      apply: "Lọc",
      reset: "Đặt lại",
      prev: "Trước",
      next: "Sau",
      close: "Đóng",
      save: "Lưu",
      cancel: "Hủy",
      active_only: "Chỉ đang hoạt động",
      all: "Tất cả",
      inspect: "Xem JSON",
      langfuse: "Mở trên Langfuse",
      no_data: "Không có dữ liệu",
      col_email: "Email",
      col_name: "Tên",
      col_role: "Vai trò",
      col_status: "Trạng thái",
      col_team: "Nhóm",
      col_models: "Mô hình cho phép",
      col_budget: "Ngân sách ($)",
      col_limits: "RPM / TPM",
      col_actions: "Thao tác",
      col_prefix: "Tiền tố khóa",
      col_alias: "Bí danh",
      col_device: "Thiết bị / Client",
      col_expires: "Hết hạn",
      col_model_name: "Tên mô hình",
      col_upstream: "Đích LiteLLM",
      col_api_base: "API Base URL",
      col_time: "Thời gian",
      col_user: "Người dùng",
      col_tokens: "Token",
      col_cost: "Chi phí ($)",
      col_latency: "Độ trễ",
      col_masked: "Bí mật đã che",
      col_trace: "Truy vết",
      col_actor: "Người thực hiện",
      col_action: "Hành động",
      col_target: "Đối tượng",
      col_details: "Chi tiết",
      model_hint: "Cho phép IP nội bộ RFC1918, loopback, dịch vụ Docker (ollama, vllm, 9router, mock-llm), *.local/*.internal/*.lan, và domain HTTPS đã khai báo trong ALLOWED_UPSTREAM_HOSTS.",
      confirm_revoke_user: "Thu hồi toàn bộ refresh token và virtual key của người dùng này trên mọi thiết bị?",
      confirm_revoke_session: "Thu hồi phiên và virtual key này?",
      confirm_delete_model: "Xóa mô hình này khỏi LiteLLM?"
    }
  };

  function t(key) {
    return (I18N[LANG] && I18N[LANG][key]) || I18N.en[key] || key;
  }

  var state = {
    user: null,
    csrfToken: "",
    activeTab: "overview",
    users: [],
    teams: [],
    sessions: [],
    sessionsActiveOnly: true,
    models: [],
    auditLogs: [],
    auditTotal: 0,
    auditOffset: 0,
    auditLimit: 25,
    auditFilters: { user_id: "", model: "", session_id: "", status: "", q: "" },
    events: [],
    eventsTotal: 0,
    eventsOffset: 0,
    stats: null,
    health: null
  };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var val = attrs[k];
        if (val === undefined || val === null) continue;
        if (k === "className") node.className = String(val);
        else if (k === "textContent") node.textContent = String(val);
        else if (k === "value") node.value = String(val);
        else if (k === "checked") node.checked = Boolean(val);
        else if (k.indexOf("on") === 0 && typeof val === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), val);
        } else {
          node.setAttribute(k, String(val));
        }
      }
    }
    if (children !== undefined) {
      var arr = Array.isArray(children) ? children : [children];
      for (var i = 0; i < arr.length; i++) {
        var child = arr[i];
        if (child === null || child === undefined) continue;
        if (typeof child === "string" || typeof child === "number") {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      }
    }
    return node;
  }

  function formatDate(iso) {
    if (!iso) return "-";
    try {
      return new Date(iso).toLocaleString();
    } catch (e) {
      return String(iso);
    }
  }

  function showToast(msg, isError) {
    var area = document.getElementById("admin-alert");
    if (!area) return;
    if (!msg) {
      area.className = "hidden";
      area.textContent = "";
      return;
    }
    area.className = isError ? "alert alert-error" : "alert alert-success";
    area.textContent = msg;
  }

  async function apiFetch(path, options) {
    var opts = options || {};
    var headers = new Headers(opts.headers || {});
    var method = (opts.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD" && state.csrfToken) {
      headers.set("X-CSRF-Token", state.csrfToken);
    }
    if (opts.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    var res = await fetch(path, {
      method: method,
      headers: headers,
      body: opts.body,
      credentials: "same-origin"
    });
    var data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      if (res.status === 401 && path !== "/admin/login") {
        state.user = null;
        state.csrfToken = "";
        renderRoot();
      }
      var errMsg = (data && (data.error_description || data.message || data.error)) || ("HTTP " + res.status);
      throw new Error(errMsg);
    }
    return data;
  }

  function applyLang(nextLang) {
    LANG = nextLang === "vi" ? "vi" : "en";
    document.documentElement.lang = LANG;
    try {
      localStorage.setItem("cv_lang", LANG);
      document.cookie = "cv_lang=" + LANG + "; Path=/; SameSite=Lax; Max-Age=31536000";
    } catch (e) {}
    renderRoot();
  }

  function toggleTheme() {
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

  function renderTopbar() {
    var right = [];
    if (state.user) {
      right.push(el("span", { className: "badge", textContent: state.user.email }));
      right.push(el("button", { type: "button", className: "btn-sm", textContent: t("refresh"), onClick: refreshAll }));
      right.push(el("button", {
        type: "button",
        className: "btn-sm btn-danger",
        textContent: t("sign_out"),
        onClick: async function() {
          try { await apiFetch("/admin/logout", { method: "POST" }); } catch (e) {}
          state.user = null;
          state.csrfToken = "";
          renderRoot();
        }
      }));
    }
    right.push(el("button", {
      type: "button",
      className: "btn-sm",
      textContent: t("lang_btn"),
      onClick: function() { applyLang(LANG === "en" ? "vi" : "en"); }
    }));
    right.push(el("button", {
      type: "button",
      className: "btn-sm",
      textContent: t("theme_btn"),
      onClick: toggleTheme
    }));

    return el("header", { className: "topbar" }, [
      el("div", { className: "brand-wrap" }, [
        el("span", { className: "brand-mark", "aria-hidden": "true", textContent: "CV" }),
        el("span", { textContent: t("brand") })
      ]),
      el("div", { className: "controls-row" }, right)
    ]);
  }

  function renderLoginView() {
    var errBox = el("div", { className: "hidden", role: "alert" });
    var emailInput = el("input", {
      id: "admin-email",
      name: "email",
      type: "email",
      autocomplete: "username",
      spellcheck: "false",
      autocapitalize: "none",
      required: "true"
    });
    var pwInput = el("input", {
      id: "admin-password",
      name: "password",
      type: "password",
      autocomplete: "current-password",
      required: "true"
    });
    var submitBtn = el("button", { type: "submit", className: "btn-primary btn-block", textContent: t("sign_in") });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errBox.className = "hidden";
        submitBtn.disabled = true;
        try {
          var res = await apiFetch("/admin/login", {
            method: "POST",
            body: JSON.stringify({ email: emailInput.value, password: pwInput.value })
          });
          state.user = res.user;
          state.csrfToken = res.csrfToken;
          await refreshAll();
        } catch (err) {
          errBox.className = "alert alert-error";
          errBox.textContent = err.message;
        } finally {
          submitBtn.disabled = false;
        }
      }
    }, [
      el("div", { className: "field" }, [
        el("label", { for: "admin-email", textContent: t("email") }),
        emailInput
      ]),
      el("div", { className: "field" }, [
        el("label", { for: "admin-password", textContent: t("password") }),
        pwInput
      ]),
      submitBtn
    ]);

    return el("main", { className: "auth-shell" }, [
      el("section", { className: "card" }, [
        el("h1", { textContent: t("sign_in_title") }),
        el("p", { className: "muted", textContent: t("sign_in_sub") }),
        errBox,
        form
      ])
    ]);
  }

  function makeStatCard(label, val, sub) {
    return el("div", { className: "stat-card" }, [
      el("div", { className: "stat-label", textContent: label }),
      el("div", { className: "stat-val", textContent: String(val) }),
      sub ? el("div", { className: "muted", textContent: sub }) : null
    ]);
  }

  function renderOverviewTab() {
    var st = state.stats;
    if (!st) return el("div", { className: "panel", textContent: "..." });
    var healthText = state.health ? state.health.litellm : "unknown";
    var healthBadgeClass = healthText === "ok" ? "badge badge-ok" : "badge badge-warn";

    return el("div", null, [
      el("div", { className: "panel", style: "margin-bottom: 1rem;" }, [
        el("div", { className: "panel-header", style: "margin-bottom: 0;" }, [
          el("strong", { textContent: t("litellm_health") }),
          el("span", { className: healthBadgeClass, textContent: String(healthText).toUpperCase() })
        ])
      ]),
      el("div", { className: "stats-grid" }, [
        makeStatCard(t("users_total"), st.users.total, st.users.active + " / " + st.users.disabled + " " + t("users_active_sub")),
        makeStatCard(t("teams_count"), st.teams),
        makeStatCard(t("active_sessions"), st.active_sessions),
        makeStatCard(t("req_24h"), st.requests_24h),
        makeStatCard(t("tokens_24h"), st.tokens_24h.toLocaleString()),
        makeStatCard(t("cost_24h"), "$" + Number(st.cost_usd_24h).toFixed(4)),
        makeStatCard(t("masked_24h"), st.secrets_masked_24h),
        makeStatCard(t("req_7d"), st.requests_7d),
        makeStatCard(t("tokens_7d"), st.tokens_7d.toLocaleString()),
        makeStatCard(t("cost_7d"), "$" + Number(st.cost_usd_7d).toFixed(4)),
        makeStatCard(t("masked_7d"), st.secrets_masked_7d)
      ])
    ]);
  }

  function openDialog(title, contentEl) {
    var dlg = document.getElementById("admin-dialog");
    if (!dlg) return;
    dlg.replaceChildren(
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.15rem;", textContent: title }),
        el("button", { type: "button", className: "btn-sm", textContent: t("close"), onClick: function() { dlg.close(); } })
      ]),
      contentEl
    );
    dlg.showModal();
    return dlg;
  }

  function openUserDialog(existing) {
    var isEdit = Boolean(existing);
    var emailIn = el("input", { type: "email", required: "true", value: existing ? existing.email : "", disabled: isEdit ? "true" : null });
    var nameIn = el("input", { type: "text", required: "true", value: existing ? existing.name : "" });
    var pwIn = el("input", { type: "password", minlength: "8", required: !isEdit ? "true" : null });
    var roleSel = el("select", null, [
      el("option", { value: "user", textContent: "user" }),
      el("option", { value: "admin", textContent: "admin" })
    ]);
    roleSel.value = existing ? existing.role : "user";

    var statusSel = el("select", null, [
      el("option", { value: "active", textContent: "active" }),
      el("option", { value: "disabled", textContent: "disabled" })
    ]);
    statusSel.value = existing ? existing.status : "active";

    var teamSel = el("select", null, [
      el("option", { value: "", textContent: "(none)" })
    ].concat(state.teams.map(function(tm) { return el("option", { value: tm.id, textContent: tm.name }); })));
    teamSel.value = (existing && existing.team_id) || "";

    var modelsIn = el("input", { type: "text", placeholder: "qwen2.5-coder, deepseek-r1", value: existing ? existing.allowed_models.join(", ") : "" });
    var budgetIn = el("input", { type: "number", step: "0.01", min: "0", value: existing && existing.max_budget_usd !== null ? existing.max_budget_usd : "" });
    var rpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.rpm_limit !== null ? existing.rpm_limit : "" });
    var tpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.tpm_limit !== null ? existing.tpm_limit : "" });
    var errEl = el("div", { className: "hidden" });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        var allowedModels = modelsIn.value.split(",").map(function(s) { return s.trim(); }).filter(Boolean);
        var payload = {
          name: nameIn.value.trim(),
          role: roleSel.value,
          status: statusSel.value,
          team_id: teamSel.value || null,
          allowed_models: allowedModels,
          max_budget_usd: budgetIn.value === "" ? null : Number(budgetIn.value),
          rpm_limit: rpmIn.value === "" ? null : Number(rpmIn.value),
          tpm_limit: tpmIn.value === "" ? null : Number(tpmIn.value)
        };
        try {
          if (isEdit) {
            await apiFetch("/admin/api/users/" + encodeURIComponent(existing.id), {
              method: "PATCH",
              body: JSON.stringify(payload)
            });
          } else {
            payload.email = emailIn.value.trim();
            payload.password = pwIn.value;
            await apiFetch("/admin/api/users", {
              method: "POST",
              body: JSON.stringify(payload)
            });
          }
          document.getElementById("admin-dialog").close();
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      el("div", { className: "field" }, [el("label", { textContent: t("email") }), emailIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_name") }), nameIn]),
      !isEdit ? el("div", { className: "field" }, [el("label", { textContent: t("password") + " (min 8)" }), pwIn]) : null,
      el("div", { className: "field" }, [el("label", { textContent: t("col_role") }), roleSel]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_status") }), statusSel]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_team") }), teamSel]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_models") }), modelsIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_budget") }), budgetIn]),
      el("div", { className: "field" }, [el("label", { textContent: "RPM" }), rpmIn]),
      el("div", { className: "field" }, [el("label", { textContent: "TPM" }), tpmIn]),
      el("div", { className: "btn-group" }, [
        el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
      ])
    ]);

    openDialog(isEdit ? t("edit") + ": " + existing.email : t("create_user"), form);
  }

  function openResetPwDialog(user) {
    var pwIn = el("input", { type: "password", minlength: "8", required: "true" });
    var errEl = el("div", { className: "hidden" });
    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        try {
          await apiFetch("/admin/api/users/" + encodeURIComponent(user.id) + "/reset-password", {
            method: "POST",
            body: JSON.stringify({ password: pwIn.value })
          });
          document.getElementById("admin-dialog").close();
          showToast("Password updated for " + user.email, false);
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      el("div", { className: "field" }, [el("label", { textContent: t("password") + " (min 8)" }), pwIn]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);
    openDialog(t("reset_pw") + ": " + user.email, form);
  }

  function renderUsersTab() {
    var tbody = el("tbody", null, state.users.length === 0
      ? [el("tr", null, [el("td", { colspan: "8", className: "muted", textContent: t("no_data") })])]
      : state.users.map(function(u) {
          var badgeClass = u.status === "active" ? "badge badge-ok" : "badge badge-bad";
          return el("tr", null, [
            el("td", { className: "mono", textContent: u.email }),
            el("td", { textContent: u.name }),
            el("td", { textContent: u.role }),
            el("td", null, [el("span", { className: badgeClass, textContent: u.status })]),
            el("td", { textContent: u.team_name || "-" }),
            el("td", { className: "mono", textContent: u.allowed_models.length ? u.allowed_models.join(", ") : "*" }),
            el("td", { className: "mono", textContent: (u.max_budget_usd !== null ? "$" + u.max_budget_usd : "-") + " / " + (u.rpm_limit ?? "-") + " / " + (u.tpm_limit ?? "-") }),
            el("td", null, [
              el("div", { className: "btn-group" }, [
                el("button", { type: "button", className: "btn-sm", textContent: t("edit"), onClick: function() { openUserDialog(u); } }),
                el("button", { type: "button", className: "btn-sm", textContent: t("reset_pw"), onClick: function() { openResetPwDialog(u); } }),
                el("button", {
                  type: "button",
                  className: "btn-sm btn-danger",
                  textContent: t("revoke_all"),
                  onClick: async function() {
                    if (!confirm(t("confirm_revoke_user"))) return;
                    try {
                      var res = await apiFetch("/admin/api/users/" + encodeURIComponent(u.id) + "/revoke", { method: "POST" });
                      showToast("Revoked tokens: " + res.revokedTokens + ", keys: " + res.revokedKeys, false);
                      await refreshAll();
                    } catch (err) {
                      showToast(err.message, true);
                    }
                  }
                })
              ])
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.1rem;", textContent: t("tab_users") }),
        el("button", { type: "button", className: "btn-primary btn-sm", textContent: t("create_user"), onClick: function() { openUserDialog(null); } })
      ]),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_users") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_email") }),
              el("th", { textContent: t("col_name") }),
              el("th", { textContent: t("col_role") }),
              el("th", { textContent: t("col_status") }),
              el("th", { textContent: t("col_team") }),
              el("th", { textContent: t("col_models") }),
              el("th", { textContent: t("col_budget") + " / " + t("col_limits") }),
              el("th", { textContent: t("col_actions") })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function openTeamDialog(existing) {
    var isEdit = Boolean(existing);
    var nameIn = el("input", { type: "text", required: "true", value: existing ? existing.name : "" });
    var modelsIn = el("input", { type: "text", placeholder: "qwen2.5-coder", value: existing ? existing.allowed_models.join(", ") : "" });
    var budgetIn = el("input", { type: "number", step: "0.01", min: "0", value: existing && existing.max_budget_usd !== null ? existing.max_budget_usd : "" });
    var rpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.rpm_limit !== null ? existing.rpm_limit : "" });
    var tpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.tpm_limit !== null ? existing.tpm_limit : "" });
    var errEl = el("div", { className: "hidden" });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        var payload = {
          name: nameIn.value.trim(),
          allowed_models: modelsIn.value.split(",").map(function(s) { return s.trim(); }).filter(Boolean),
          max_budget_usd: budgetIn.value === "" ? null : Number(budgetIn.value),
          rpm_limit: rpmIn.value === "" ? null : Number(rpmIn.value),
          tpm_limit: tpmIn.value === "" ? null : Number(tpmIn.value)
        };
        try {
          if (isEdit) {
            await apiFetch("/admin/api/teams/" + encodeURIComponent(existing.id), { method: "PATCH", body: JSON.stringify(payload) });
          } else {
            await apiFetch("/admin/api/teams", { method: "POST", body: JSON.stringify(payload) });
          }
          document.getElementById("admin-dialog").close();
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      el("div", { className: "field" }, [el("label", { textContent: t("col_name") }), nameIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_models") }), modelsIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_budget") }), budgetIn]),
      el("div", { className: "field" }, [el("label", { textContent: "RPM" }), rpmIn]),
      el("div", { className: "field" }, [el("label", { textContent: "TPM" }), tpmIn]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);
    openDialog(isEdit ? t("edit") + ": " + existing.name : t("create_team"), form);
  }

  function renderTeamsTab() {
    var tbody = el("tbody", null, state.teams.length === 0
      ? [el("tr", null, [el("td", { colspan: "5", className: "muted", textContent: t("no_data") })])]
      : state.teams.map(function(tm) {
          return el("tr", null, [
            el("td", { textContent: tm.name }),
            el("td", { className: "mono", textContent: tm.allowed_models.length ? tm.allowed_models.join(", ") : "*" }),
            el("td", { className: "mono", textContent: tm.max_budget_usd !== null ? "$" + tm.max_budget_usd : "-" }),
            el("td", { className: "mono", textContent: (tm.rpm_limit ?? "-") + " / " + (tm.tpm_limit ?? "-") }),
            el("td", null, [
              el("button", { type: "button", className: "btn-sm", textContent: t("edit"), onClick: function() { openTeamDialog(tm); } })
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.1rem;", textContent: t("tab_teams") }),
        el("button", { type: "button", className: "btn-primary btn-sm", textContent: t("create_team"), onClick: function() { openTeamDialog(null); } })
      ]),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_teams") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_name") }),
              el("th", { textContent: t("col_models") }),
              el("th", { textContent: t("col_budget") }),
              el("th", { textContent: t("col_limits") }),
              el("th", { textContent: t("col_actions") })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function renderSessionsTab() {
    var tbody = el("tbody", null, state.sessions.length === 0
      ? [el("tr", null, [el("td", { colspan: "7", className: "muted", textContent: t("no_data") })])]
      : state.sessions.map(function(s) {
          var badgeClass = s.active ? "badge badge-ok" : "badge badge-bad";
          return el("tr", null, [
            el("td", { className: "mono", textContent: s.key_prefix }),
            el("td", { className: "mono", textContent: s.key_alias }),
            el("td", { className: "mono", textContent: s.user_email }),
            el("td", { className: "mono", textContent: (s.client_type || "-") + " / " + (s.device_id || "-") }),
            el("td", { textContent: formatDate(s.expires_at) }),
            el("td", null, [el("span", { className: badgeClass, textContent: s.active ? "active" : (s.revoked_at ? "revoked" : "expired") })]),
            el("td", null, [
              s.active
                ? el("button", {
                    type: "button",
                    className: "btn-sm btn-danger",
                    textContent: t("revoke"),
                    onClick: async function() {
                      if (!confirm(t("confirm_revoke_session"))) return;
                      try {
                        await apiFetch("/admin/api/sessions/" + encodeURIComponent(s.id) + "/revoke", { method: "POST" });
                        await refreshAll();
                      } catch (err) {
                        showToast(err.message, true);
                      }
                    }
                  })
                : el("span", { className: "muted", textContent: "-" })
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.1rem;", textContent: t("tab_sessions") }),
        el("div", { className: "btn-group" }, [
          el("button", {
            type: "button",
            className: state.sessionsActiveOnly ? "btn-primary btn-sm" : "btn-sm",
            textContent: t("active_only"),
            onClick: async function() { state.sessionsActiveOnly = true; await loadSessions(); renderRoot(); }
          }),
          el("button", {
            type: "button",
            className: !state.sessionsActiveOnly ? "btn-primary btn-sm" : "btn-sm",
            textContent: t("all"),
            onClick: async function() { state.sessionsActiveOnly = false; await loadSessions(); renderRoot(); }
          })
        ])
      ]),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_sessions") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_prefix") }),
              el("th", { textContent: t("col_alias") }),
              el("th", { textContent: t("col_user") }),
              el("th", { textContent: t("col_device") }),
              el("th", { textContent: t("col_expires") }),
              el("th", { textContent: t("col_status") }),
              el("th", { textContent: t("col_actions") })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function openAddModelDialog() {
    var nameIn = el("input", { type: "text", required: "true", placeholder: "qwen3-coder-flash" });
    var targetIn = el("input", { type: "text", required: "true", placeholder: "openai/qwen3-coder-flash" });
    var apiBaseIn = el("input", { type: "url", required: "true", placeholder: "http://192.168.82.50:11434/v1" });
    var apiKeyIn = el("input", { type: "password", placeholder: "API key (encrypted in LiteLLM DB)" });
    var rpmIn = el("input", { type: "number", min: "1" });
    var tpmIn = el("input", { type: "number", min: "1" });
    var errEl = el("div", { className: "hidden" });
    var discoveredSel = el("select", { className: "hidden" });
    discoveredSel.addEventListener("change", function() {
      var picked = discoveredSel.value;
      if (!picked) return;
      nameIn.value = picked;
      targetIn.value = "openai/" + picked;
    });
    var discoverBtn = el("button", {
      type: "button",
      className: "btn-sm",
      textContent: t("discover_models"),
      onClick: async function() {
        errEl.className = "hidden";
        var base = apiBaseIn.value.trim();
        if (!base) {
          errEl.className = "alert alert-error";
          errEl.textContent = "API Base URL is required";
          return;
        }
        discoverBtn.disabled = true;
        try {
          var res = await apiFetch("/admin/api/models/discover", {
            method: "POST",
            body: JSON.stringify({ api_base: base, api_key: apiKeyIn.value || undefined })
          });
          var list = res.models || [];
          discoveredSel.textContent = "";
          discoveredSel.appendChild(el("option", { value: "", textContent: "-- " + list.length + " models found --" }));
          list.forEach(function(id) {
            discoveredSel.appendChild(el("option", { value: id, textContent: id }));
          });
          discoveredSel.className = "";
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        } finally {
          discoverBtn.disabled = false;
        }
      }
    });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        try {
          await apiFetch("/admin/api/models", {
            method: "POST",
            body: JSON.stringify({
              model_name: nameIn.value.trim(),
              litellm_model: targetIn.value.trim(),
              api_base: apiBaseIn.value.trim(),
              api_key: apiKeyIn.value || undefined,
              rpm: rpmIn.value ? Number(rpmIn.value) : null,
              tpm: tpmIn.value ? Number(tpmIn.value) : null
            })
          });
          document.getElementById("admin-dialog").close();
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      el("p", { className: "muted", textContent: t("model_hint") }),
      errEl,
      el("div", { className: "field" }, [el("label", { textContent: t("col_api_base") }), apiBaseIn]),
      el("div", { className: "field" }, [el("label", { textContent: "API Key" }), apiKeyIn]),
      el("div", { className: "field", style: "display:flex; gap:8px; align-items:center;" }, [discoverBtn, discoveredSel]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_model_name") }), nameIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_upstream") }), targetIn]),
      el("div", { className: "field" }, [el("label", { textContent: "RPM" }), rpmIn]),
      el("div", { className: "field" }, [el("label", { textContent: "TPM" }), tpmIn]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);
    openDialog(t("add_model"), form);
  }

  function renderModelsTab() {
    var poolCounts = {};
    state.models.forEach(function(m) {
      poolCounts[m.model_name] = (poolCounts[m.model_name] || 0) + 1;
    });
    var tbody = el("tbody", null, state.models.length === 0
      ? [el("tr", null, [el("td", { colspan: "5", className: "muted", textContent: t("no_data") })])]
      : state.models.map(function(m) {
          var count = poolCounts[m.model_name] || 1;
          var nameCell = count > 1
            ? el("td", { className: "mono" }, [
                document.createTextNode(m.model_name + " "),
                el("span", { className: "badge", textContent: count + "x" })
              ])
            : el("td", { className: "mono", textContent: m.model_name });
          return el("tr", null, [
            nameCell,
            el("td", { className: "mono", textContent: m.litellm_model }),
            el("td", { className: "mono", textContent: m.api_base || "-" }),
            el("td", { className: "mono", textContent: (m.rpm ?? "-") + " / " + (m.tpm ?? "-") }),
            el("td", null, [
              el("button", {
                type: "button",
                className: "btn-sm btn-danger",
                textContent: t("delete"),
                onClick: async function() {
                  if (!confirm(t("confirm_delete_model"))) return;
                  try {
                    await apiFetch("/admin/api/models/" + encodeURIComponent(m.id), { method: "DELETE" });
                    await refreshAll();
                  } catch (err) {
                    showToast(err.message, true);
                  }
                }
              })
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.1rem;", textContent: t("tab_models") }),
        el("button", { type: "button", className: "btn-primary btn-sm", textContent: t("add_model"), onClick: openAddModelDialog })
      ]),
      el("p", { className: "muted", style: "margin:0 0 12px 0; font-size:0.85rem;", textContent: t("pool_banner") }),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_models") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_model_name") }),
              el("th", { textContent: t("col_upstream") }),
              el("th", { textContent: t("col_api_base") }),
              el("th", { textContent: t("col_limits") }),
              el("th", { textContent: t("col_actions") })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function openAuditInspectDialog(log) {
    var content = el("div", null, [
      el("div", { className: "muted mono", style: "margin-bottom:0.65rem;", textContent: "Trace: " + log.trace_id + " | Model: " + log.model + " | User: " + (log.user_email || log.user_id) }),
      log.langfuse_url
        ? el("p", null, [el("a", { href: log.langfuse_url, target: "_blank", rel: "noopener noreferrer", className: "btn btn-sm", textContent: t("langfuse") })])
        : null,
      log.secrets_masked_rules && log.secrets_masked_rules.length > 0
        ? el("div", { style: "margin-bottom:0.75rem;" }, log.secrets_masked_rules.map(function(r) {
            return el("span", { className: "badge badge-warn", style: "margin-right:0.35rem;", textContent: r });
          }))
        : null,
      log.error_message
        ? el("div", { className: "alert alert-error", textContent: log.error_message })
        : null,
      el("strong", { textContent: "input_json" }),
      el("pre", { className: "json-view", textContent: JSON.stringify(log.input_json, null, 2) }),
      el("strong", { style: "display:block; margin-top:0.85rem;", textContent: "output_json" }),
      el("pre", { className: "json-view", textContent: log.output_json ? JSON.stringify(log.output_json, null, 2) : "null" })
    ]);
    openDialog(t("inspect"), content);
  }

  function renderAuditTab() {
    var f = state.auditFilters;
    var userIn = el("input", { type: "text", placeholder: "user_id", value: f.user_id });
    var modelIn = el("input", { type: "text", placeholder: "model", value: f.model });
    var sessionIn = el("input", { type: "text", placeholder: "session_id", value: f.session_id });
    var statusIn = el("input", { type: "text", placeholder: "status", value: f.status });
    var qIn = el("input", { type: "search", placeholder: "search q...", value: f.q });

    var filterForm = el("form", {
      className: "filters-bar",
      onSubmit: async function(e) {
        e.preventDefault();
        state.auditFilters = {
          user_id: userIn.value.trim(),
          model: modelIn.value.trim(),
          session_id: sessionIn.value.trim(),
          status: statusIn.value.trim(),
          q: qIn.value.trim()
        };
        state.auditOffset = 0;
        await loadAuditLogs();
        renderRoot();
      }
    }, [
      el("div", { className: "field" }, [el("label", { textContent: "user_id" }), userIn]),
      el("div", { className: "field" }, [el("label", { textContent: "model" }), modelIn]),
      el("div", { className: "field" }, [el("label", { textContent: "session_id" }), sessionIn]),
      el("div", { className: "field" }, [el("label", { textContent: "status" }), statusIn]),
      el("div", { className: "field" }, [el("label", { textContent: "q" }), qIn]),
      el("button", { type: "submit", className: "btn-primary btn-sm", textContent: t("apply") }),
      el("button", {
        type: "button",
        className: "btn-sm",
        textContent: t("reset"),
        onClick: async function() {
          state.auditFilters = { user_id: "", model: "", session_id: "", status: "", q: "" };
          state.auditOffset = 0;
          await loadAuditLogs();
          renderRoot();
        }
      })
    ]);

    var tbody = el("tbody", null, state.auditLogs.length === 0
      ? [el("tr", null, [el("td", { colspan: "8", className: "muted", textContent: t("no_data") })])]
      : state.auditLogs.map(function(log) {
          var badgeClass = log.status === "success" || log.status === "ok" ? "badge badge-ok" : "badge badge-bad";
          var maskClass = log.secrets_masked_count > 0 ? "badge badge-warn" : "badge";
          return el("tr", null, [
            el("td", { textContent: formatDate(log.created_at) }),
            el("td", { className: "mono", textContent: log.user_email || log.user_id }),
            el("td", { className: "mono", textContent: log.model }),
            el("td", null, [el("span", { className: badgeClass, textContent: log.status })]),
            el("td", { className: "mono", textContent: log.prompt_tokens + " / " + log.completion_tokens + " (" + log.total_tokens + ")" }),
            el("td", { className: "mono", textContent: "$" + Number(log.cost_usd).toFixed(4) + " · " + log.latency_ms + "ms" }),
            el("td", null, [el("span", { className: maskClass, textContent: String(log.secrets_masked_count) + (log.secrets_masked_rules.length ? " (" + log.secrets_masked_rules.join(",") + ")" : "") })]),
            el("td", null, [
              el("div", { className: "btn-group" }, [
                el("button", { type: "button", className: "btn-sm", textContent: t("inspect"), onClick: function() { openAuditInspectDialog(log); } }),
                log.langfuse_url
                  ? el("a", { href: log.langfuse_url, target: "_blank", rel: "noopener noreferrer", className: "btn btn-sm", textContent: "Langfuse" })
                  : null
              ])
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.1rem;", textContent: t("tab_audit") })
      ]),
      filterForm,
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_audit") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_time") }),
              el("th", { textContent: t("col_user") }),
              el("th", { textContent: t("col_model_name") }),
              el("th", { textContent: t("col_status") }),
              el("th", { textContent: t("col_tokens") }),
              el("th", { textContent: t("col_cost") + " / " + t("col_latency") }),
              el("th", { textContent: t("col_masked") }),
              el("th", { textContent: t("col_actions") })
            ])
          ]),
          tbody
        ])
      ]),
      el("div", { className: "pagination" }, [
        el("span", { className: "muted", textContent: "Total: " + state.auditTotal }),
        el("div", { className: "btn-group" }, [
          el("button", {
            type: "button",
            className: "btn-sm",
            disabled: state.auditOffset <= 0 ? "true" : null,
            textContent: t("prev"),
            onClick: async function() {
              state.auditOffset = Math.max(0, state.auditOffset - state.auditLimit);
              await loadAuditLogs();
              renderRoot();
            }
          }),
          el("button", {
            type: "button",
            className: "btn-sm",
            disabled: state.auditOffset + state.auditLimit >= state.auditTotal ? "true" : null,
            textContent: t("next"),
            onClick: async function() {
              state.auditOffset += state.auditLimit;
              await loadAuditLogs();
              renderRoot();
            }
          })
        ])
      ])
    ]);
  }

  function renderEventsTab() {
    var tbody = el("tbody", null, state.events.length === 0
      ? [el("tr", null, [el("td", { colspan: "5", className: "muted", textContent: t("no_data") })])]
      : state.events.map(function(ev) {
          return el("tr", null, [
            el("td", { textContent: formatDate(ev.created_at) }),
            el("td", { className: "mono", textContent: ev.actor_email || ev.actor_user_id || "system" }),
            el("td", { className: "mono", textContent: ev.action }),
            el("td", { className: "mono", textContent: (ev.target_type || "-") + ":" + (ev.target_id || "-") }),
            el("td", { className: "mono", textContent: JSON.stringify(ev.details_json) })
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { style: "margin:0; font-size:1.1rem;", textContent: t("tab_events") })
      ]),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_events") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_time") }),
              el("th", { textContent: t("col_actor") }),
              el("th", { textContent: t("col_action") }),
              el("th", { textContent: t("col_target") }),
              el("th", { textContent: t("col_details") })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function renderDashboard() {
    var tabs = [
      { id: "overview", label: t("tab_overview") },
      { id: "users", label: t("tab_users") },
      { id: "teams", label: t("tab_teams") },
      { id: "sessions", label: t("tab_sessions") },
      { id: "models", label: t("tab_models") },
      { id: "audit", label: t("tab_audit") },
      { id: "events", label: t("tab_events") }
    ];

    var tabBar = el("div", { className: "tabs", role: "tablist" }, tabs.map(function(tb) {
      return el("button", {
        type: "button",
        role: "tab",
        className: "tab-btn btn-sm",
        "aria-selected": state.activeTab === tb.id ? "true" : "false",
        textContent: tb.label,
        onClick: function() {
          state.activeTab = tb.id;
          renderRoot();
        }
      });
    }));

    var body = null;
    if (state.activeTab === "overview") body = renderOverviewTab();
    else if (state.activeTab === "users") body = renderUsersTab();
    else if (state.activeTab === "teams") body = renderTeamsTab();
    else if (state.activeTab === "sessions") body = renderSessionsTab();
    else if (state.activeTab === "models") body = renderModelsTab();
    else if (state.activeTab === "audit") body = renderAuditTab();
    else body = renderEventsTab();

    return el("main", { className: "admin-main" }, [
      el("div", { id: "admin-alert", className: "hidden", role: "status" }),
      tabBar,
      body
    ]);
  }

  function renderRoot() {
    var app = document.getElementById("admin-app");
    if (!app) return;
    var nodes = [renderTopbar()];
    if (!state.user) nodes.push(renderLoginView());
    else nodes.push(renderDashboard());
    app.replaceChildren.apply(app, nodes);
  }

  async function loadSessions() {
    var res = await apiFetch("/admin/api/sessions?active=" + (state.sessionsActiveOnly ? "true" : "false"));
    state.sessions = res.sessions || [];
  }

  async function loadAuditLogs() {
    var p = new URLSearchParams();
    p.set("limit", String(state.auditLimit));
    p.set("offset", String(state.auditOffset));
    if (state.auditFilters.user_id) p.set("user_id", state.auditFilters.user_id);
    if (state.auditFilters.model) p.set("model", state.auditFilters.model);
    if (state.auditFilters.session_id) p.set("session_id", state.auditFilters.session_id);
    if (state.auditFilters.status) p.set("status", state.auditFilters.status);
    if (state.auditFilters.q) p.set("q", state.auditFilters.q);
    var res = await apiFetch("/admin/api/audit-logs?" + p.toString());
    state.auditLogs = res.logs || [];
    state.auditTotal = res.total || 0;
  }

  async function refreshAll() {
    if (!state.user) return;
    var results = await Promise.allSettled([
      apiFetch("/healthz"),
      apiFetch("/admin/api/stats"),
      apiFetch("/admin/api/users"),
      apiFetch("/admin/api/teams"),
      loadSessions(),
      apiFetch("/admin/api/models"),
      loadAuditLogs(),
      apiFetch("/admin/api/admin-events?limit=50&offset=0")
    ]);
    if (results[0].status === "fulfilled") state.health = results[0].value;
    if (results[1].status === "fulfilled") state.stats = results[1].value;
    if (results[2].status === "fulfilled") state.users = results[2].value.users || [];
    if (results[3].status === "fulfilled") state.teams = results[3].value.teams || [];
    if (results[5].status === "fulfilled") state.models = results[5].value.models || [];
    if (results[7].status === "fulfilled") {
      state.events = results[7].value.events || [];
      state.eventsTotal = results[7].value.total || 0;
    }
    renderRoot();
  }

  async function boot() {
    renderRoot();
    try {
      var me = await apiFetch("/admin/api/me");
      state.user = me.user;
      state.csrfToken = me.csrfToken;
      await refreshAll();
    } catch (e) {
      state.user = null;
      renderRoot();
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
`;

  return `<!doctype html>
<html lang="${opts.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <script nonce="${escapeHtml(opts.cspNonce)}">${FOUC_THEME_SCRIPT}</script>
  <title>CodeVista Admin Console</title>
  <style nonce="${escapeHtml(opts.cspNonce)}">${BASE_CSS}</style>
</head>
<body>
  <div id="admin-app"></div>
  <dialog id="admin-dialog"></dialog>
  <script nonce="${escapeHtml(opts.cspNonce)}">${adminScript}</script>
</body>
</html>`;
}
