import { escapeHtml, type UiLang } from "./i18n.ts";
import { ADMIN_CSS, BASE_CSS, FOUC_THEME_SCRIPT } from "./styles.ts";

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
      brand: "CodeVista",
      console_admin: "Admin Console",
      console_manager: "Project Manager Console",
      sign_in_title: "Console Sign In",
      sign_in_sub: "Sign in with an Administrator or Project Manager account",
      sign_in_role_note: "Administrators manage all projects, users, models, and pricing. Project Managers view cost, efficiency, members, and audit logs for their assigned projects.",
      email: "Work Email",
      password: "Password",
      sign_in: "Sign In",
      sign_out: "Sign Out",
      refresh: "Refresh",
      lang_btn: "TIẾNG VIỆT",
      theme_btn: "Theme",
      menu: "Menu",
      nav_group_analytics: "Analytics & Cost",
      nav_group_gov: "Governance",
      nav_group_obs: "Observability",
      tab_overview: "Overview",
      tab_projects: "Projects & Costs",
      tab_users: "Users & Teams",
      tab_teams: "Teams",
      tab_sessions: "Active Keys",
      tab_models: "AI Router & Pricing",
      tab_audit: "Masked Audit Logs",
      tab_events: "Admin Events",
      period_7: "7d",
      period_14: "14d",
      period_30: "30d",
      period_all: "All",
      litellm_ok: "LiteLLM OK",
      litellm_degraded: "LiteLLM Degraded",
      open_langfuse: "Langfuse Traces",
      role_admin: "Admin",
      role_manager: "Manager",
      role_user: "User",
      kpi_total_spend: "Total Spend",
      kpi_budget_used: "of budget",
      kpi_no_budget: "No budget cap set",
      kpi_unassigned: "unassigned",
      kpi_requests: "Requests & Reliability",
      kpi_success_rate: "success",
      kpi_tokens: "Tokens & Speed",
      kpi_avg_latency: "avg latency",
      kpi_scope: "Projects & Security",
      kpi_active_projects: "active projects",
      kpi_secrets_masked: "secrets masked",
      kpi_cost_per_req: "Avg Cost / Request",
      kpi_tokens_per_req: "Avg Tokens / Request",
      kpi_spend_vs_budget: "Spend vs Budget",
      pricing_callout_admin: "Token usage is recorded, but unit pricing ($ / 1M tokens) is not configured yet — so USD cost displays $0.00. Configure model pricing to track real project spend.",
      pricing_callout_mgr: "Token usage is recorded, but unit pricing ($ / 1M tokens) has not been configured by an administrator yet.",
      configure_pricing: "Configure Pricing",
      chart_project_spend: "Project Spend vs Budget",
      chart_project_spend_sub: "Click any project bar to verify per-member cost and efficiency",
      chart_daily_trend: "Daily Usage Trend",
      chart_daily_trend_sub: "Spend and volume across the selected period (UTC)",
      metric_cost: "Cost ($)",
      metric_requests: "Requests",
      models_breakdown: "Model Cost & Efficiency",
      models_breakdown_sub: "Compare spend, token throughput, reliability, and latency across models",
      projects_title: "Projects & Cost Verification",
      projects_sub: "Each project has 1 Project Manager and team members for clear budget ownership and ROI verification",
      create_project: "Create Project",
      edit_project: "Edit Project",
      delete_project: "Delete Project",
      back_to_projects: "All Projects",
      project_manager_label: "Project Manager",
      unassigned_manager: "No manager assigned",
      members_count: "members",
      active_members_short: "active",
      inspect_project: "Inspect Cost & Members",
      add_member: "Add Member",
      remove_member: "Remove",
      set_default_project: "Set Default",
      default_badge: "Default",
      export_csv: "Export CSV",
      view_audit_logs: "Audit Logs",
      member_cost_title: "Member Cost & Efficiency Verification",
      member_cost_sub: "Verify individual spend share, cost per request, latency, and masked secrets",
      project_code: "Project Code",
      project_name: "Project Name",
      project_desc: "Description",
      project_budget: "Budget Cap (USD)",
      project_status: "Status",
      project_members_pick: "Initial Team Members",
      select_user: "Select User",
      set_as_default_label: "Set as this user's default project for automatic cost attribution",
      no_projects_title: "No projects yet",
      no_projects_desc_admin: "Create your first project with a Project Manager and members to track budget burn and verify AI efficiency.",
      no_projects_desc_mgr: "You are not currently assigned as Project Manager for any project.",
      search_projects: "Search code, name, or manager...",
      search_users: "Search name or email...",
      filter_all: "All",
      filter_active: "Active",
      filter_archived: "Archived",
      create_user: "Create User",
      create_team: "Create Team",
      edit: "Edit",
      reset_pw: "Reset PW",
      revoke_all: "Revoke All",
      revoke: "Revoke",
      delete: "Delete",
      add_model: "Add Model / Key",
      discover_models: "Discover /models",
      set_price: "Set Price",
      add_pricing: "Add Pricing Rule",
      pricing_section_title: "Model Unit Pricing ($ / 1M Tokens)",
      pricing_section_sub: "Used to compute exact project & member USD costs when upstream providers do not report cost",
      input_price_1m: "Input Cost ($ / 1M tokens)",
      output_price_1m: "Output Cost ($ / 1M tokens)",
      price_not_set: "Not set",
      pool_banner: "Multi-user key pool: add multiple API keys under the same Model Name for automatic rotation, retries & 429 cooldown (LiteLLM router). For subscription OAuth accounts, connect 9Router at http://9router:20128/v1.",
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
      col_project: "Project",
      col_default_project: "Default Project",
      col_models: "Allowed Models",
      col_budget: "Budget ($)",
      col_limits: "RPM / TPM",
      col_pricing: "Unit Price ($/1M)",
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
      col_member: "Member",
      col_requests: "Requests",
      col_tokens: "Tokens (In / Out)",
      col_cost: "Cost ($)",
      col_share: "Share",
      col_cost_req: "$ / Req",
      col_success: "Success",
      col_latency: "Latency",
      col_masked: "Masked",
      col_actor: "Actor",
      col_action: "Action",
      col_target: "Target",
      col_details: "Details",
      model_hint: "Allows private RFC1918 IPs, loopback, Docker services (ollama, vllm, 9router, mock-llm), *.local/*.internal/*.lan, plus HTTPS hosts allowlisted via ALLOWED_UPSTREAM_HOSTS.",
      confirm_revoke_user: "Revoke all active refresh tokens and virtual keys for this user across all devices?",
      confirm_revoke_session: "Revoke this active session and its virtual key?",
      confirm_delete_model: "Delete this model from LiteLLM?",
      confirm_delete_project: "Delete this project? Historical audit logs are preserved but will become unassigned.",
      confirm_remove_member: "Remove this member from the project?",
      confirm_delete_pricing: "Delete this model pricing rule?",
      toast_saved: "Saved successfully",
      toast_member_added: "Member added to project",
      toast_member_removed: "Member removed from project",
      toast_default_updated: "Default project updated",
      toast_project_deleted: "Project deleted",
      toast_pricing_saved: "Model pricing saved",
      toast_pw_updated: "Password updated for "
    },
    vi: {
      brand: "CodeVista",
      console_admin: "Trang Quản Trị",
      console_manager: "Quản Lý Dự Án",
      sign_in_title: "Đăng Nhập Hệ Thống",
      sign_in_sub: "Đăng nhập bằng tài khoản Quản trị viên (Admin) hoặc Quản lý dự án (Manager)",
      sign_in_role_note: "Admin quản lý toàn bộ dự án, người dùng, mô hình và đơn giá. Quản lý dự án xem chi phí, hiệu quả, thành viên và nhật ký trong các dự án mình phụ trách.",
      email: "Email nội bộ",
      password: "Mật khẩu",
      sign_in: "Đăng nhập",
      sign_out: "Đăng xuất",
      refresh: "Làm mới",
      lang_btn: "ENGLISH",
      theme_btn: "Giao diện",
      menu: "Menu",
      nav_group_analytics: "Phân tích & Chi phí",
      nav_group_gov: "Quản trị hệ thống",
      nav_group_obs: "Giám sát & Nhật ký",
      tab_overview: "Tổng quan",
      tab_projects: "Dự án & Chi phí",
      tab_users: "Người dùng & Nhóm",
      tab_teams: "Nhóm",
      tab_sessions: "Phiên / Key",
      tab_models: "AI Router & Đơn giá",
      tab_audit: "Nhật ký I/O đã che",
      tab_events: "Sự kiện quản trị",
      period_7: "7 ngày",
      period_14: "14 ngày",
      period_30: "30 ngày",
      period_all: "Tất cả",
      litellm_ok: "LiteLLM ổn định",
      litellm_degraded: "LiteLLM cảnh báo",
      open_langfuse: "Mở Langfuse",
      role_admin: "Admin",
      role_manager: "Quản lý",
      role_user: "Thành viên",
      kpi_total_spend: "Tổng chi phí",
      kpi_budget_used: "ngân sách",
      kpi_no_budget: "Chưa đặt hạn mức",
      kpi_unassigned: "chưa gán dự án",
      kpi_requests: "Lượt gọi & Tỷ lệ thành công",
      kpi_success_rate: "thành công",
      kpi_tokens: "Token & Tốc độ",
      kpi_avg_latency: "độ trễ TB",
      kpi_scope: "Dự án & Bảo mật",
      kpi_active_projects: "dự án hoạt động",
      kpi_secrets_masked: "bí mật đã che",
      kpi_cost_per_req: "Chi phí TB / Lượt gọi",
      kpi_tokens_per_req: "Token TB / Lượt gọi",
      kpi_spend_vs_budget: "Chi phí / Ngân sách",
      pricing_callout_admin: "Hệ thống đã ghi nhận lượng token sử dụng, nhưng chưa cấu hình đơn giá ($ / 1M token) nên chi phí USD đang là $0.00. Hãy thiết lập đơn giá để đối soát chi phí dự án chính xác.",
      pricing_callout_mgr: "Hệ thống đã ghi nhận token sử dụng nhưng Admin chưa cấu hình đơn giá ($ / 1M token) cho mô hình.",
      configure_pricing: "Thiết lập đơn giá",
      chart_project_spend: "Chi phí dự án so với Ngân sách",
      chart_project_spend_sub: "Bấm vào từng dự án để kiểm tra chi phí và hiệu quả theo từng thành viên",
      chart_daily_trend: "Xu hướng sử dụng theo ngày",
      chart_daily_trend_sub: "Chi phí và số lượt gọi trong khoảng thời gian đã chọn (UTC)",
      metric_cost: "Chi phí ($)",
      metric_requests: "Lượt gọi",
      models_breakdown: "Phân bổ Chi phí & Hiệu quả theo Mô hình",
      models_breakdown_sub: "So sánh chi phí, lượng token, tỷ lệ thành công và độ trễ giữa các mô hình",
      projects_title: "Quản lý Dự án & Đối soát Chi phí",
      projects_sub: "Mỗi dự án gồm 1 Người quản lý (PM) và nhiều thành viên để theo dõi chi phí và đánh giá hiệu quả rõ ràng",
      create_project: "Tạo dự án",
      edit_project: "Sửa dự án",
      delete_project: "Xóa dự án",
      back_to_projects: "Tất cả dự án",
      project_manager_label: "Quản lý dự án",
      unassigned_manager: "Chưa gán quản lý",
      members_count: "thành viên",
      active_members_short: "đang dùng",
      inspect_project: "Xem chi phí & Thành viên",
      add_member: "Thêm thành viên",
      remove_member: "Gỡ khỏi dự án",
      set_default_project: "Đặt mặc định",
      default_badge: "Mặc định",
      export_csv: "Xuất CSV",
      view_audit_logs: "Xem nhật ký",
      member_cost_title: "Đối soát Chi phí & Hiệu quả theo Thành viên",
      member_cost_sub: "Kiểm tra tỷ trọng chi phí, chi phí/lượt gọi, độ trễ và bí mật đã che của từng người dùng",
      project_code: "Mã dự án",
      project_name: "Tên dự án",
      project_desc: "Mô tả",
      project_budget: "Ngân sách tối đa (USD)",
      project_status: "Trạng thái",
      project_members_pick: "Thành viên ban đầu",
      select_user: "Chọn người dùng",
      set_as_default_label: "Đặt làm dự án mặc định của người dùng này để tự động ghi nhận chi phí",
      no_projects_title: "Chưa có dự án nào",
      no_projects_desc_admin: "Tạo dự án đầu tiên kèm 1 người quản lý và các thành viên để bắt đầu theo dõi ngân sách và hiệu quả AI.",
      no_projects_desc_mgr: "Bạn hiện chưa được phân công quản lý dự án nào.",
      search_projects: "Tìm theo mã, tên dự án hoặc quản lý...",
      search_users: "Tìm theo tên hoặc email...",
      filter_all: "Tất cả",
      filter_active: "Hoạt động",
      filter_archived: "Lưu trữ",
      create_user: "Tạo người dùng",
      create_team: "Tạo nhóm",
      edit: "Sửa",
      reset_pw: "Đặt lại MK",
      revoke_all: "Thu hồi hết",
      revoke: "Thu hồi",
      delete: "Xóa",
      add_model: "Thêm mô hình / Key",
      discover_models: "Quét /models",
      set_price: "Đặt giá",
      add_pricing: "Thêm đơn giá",
      pricing_section_title: "Bảng đơn giá Mô hình ($ / 1M Token)",
      pricing_section_sub: "Dùng để tính chính xác chi phí USD cho dự án và từng thành viên khi upstream không trả về giá",
      input_price_1m: "Đơn giá Input ($ / 1M token)",
      output_price_1m: "Đơn giá Output ($ / 1M token)",
      price_not_set: "Chưa đặt giá",
      pool_banner: "Chia tải nhiều người dùng (kiểu 9Router): thêm nhiều API key cùng Tên mô hình để tự xoay vòng, retry & cooldown khi 429. Hoặc nối 9Router tại http://9router:20128/v1.",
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
      langfuse: "Mở Langfuse",
      no_data: "Không có dữ liệu",
      col_email: "Email",
      col_name: "Tên",
      col_role: "Vai trò",
      col_status: "Trạng thái",
      col_team: "Nhóm",
      col_project: "Dự án",
      col_default_project: "Dự án mặc định",
      col_models: "Mô hình cho phép",
      col_budget: "Ngân sách ($)",
      col_limits: "RPM / TPM",
      col_pricing: "Đơn giá ($/1M)",
      col_actions: "Thao tác",
      col_prefix: "Tiền tố key",
      col_alias: "Bí danh",
      col_device: "Thiết bị / Client",
      col_expires: "Hết hạn",
      col_model_name: "Tên mô hình",
      col_upstream: "Đích LiteLLM",
      col_api_base: "API Base URL",
      col_time: "Thời gian",
      col_user: "Người dùng",
      col_member: "Thành viên",
      col_requests: "Lượt gọi",
      col_tokens: "Token (Vào / Ra)",
      col_cost: "Chi phí ($)",
      col_share: "Tỷ trọng",
      col_cost_req: "$ / Lượt",
      col_success: "Thành công",
      col_latency: "Độ trễ",
      col_masked: "Đã che",
      col_actor: "Người thực hiện",
      col_action: "Hành động",
      col_target: "Đối tượng",
      col_details: "Chi tiết",
      model_hint: "Cho phép IP nội bộ RFC1918, loopback, dịch vụ Docker (ollama, vllm, 9router, mock-llm), *.local/*.internal/*.lan, và domain HTTPS đã khai báo trong ALLOWED_UPSTREAM_HOSTS.",
      confirm_revoke_user: "Thu hồi toàn bộ refresh token và virtual key của người dùng này trên mọi thiết bị?",
      confirm_revoke_session: "Thu hồi phiên và virtual key này?",
      confirm_delete_model: "Xóa mô hình này khỏi LiteLLM?",
      confirm_delete_project: "Xóa dự án này? Nhật ký lịch sử vẫn được giữ nguyên nhưng không còn gắn với dự án này.",
      confirm_remove_member: "Gỡ thành viên này khỏi dự án?",
      confirm_delete_pricing: "Xóa quy tắc đơn giá của mô hình này?",
      toast_saved: "Đã lưu thành công",
      toast_member_added: "Đã thêm thành viên vào dự án",
      toast_member_removed: "Đã gỡ thành viên khỏi dự án",
      toast_default_updated: "Đã cập nhật dự án mặc định",
      toast_project_deleted: "Đã xóa dự án",
      toast_pricing_saved: "Đã lưu đơn giá mô hình",
      toast_pw_updated: "Đã cập nhật mật khẩu cho "
    }
  };

  function t(key) {
    return (I18N[LANG] && I18N[LANG][key]) || I18N.en[key] || key;
  }

  var state = {
    user: null,
    csrfToken: "",
    langfuseUrl: null,
    activeTab: "overview",
    days: 30,
    chartMetric: "cost",
    selectedProjectId: null,
    projectDetail: null,
    projectSearch: "",
    projectStatusFilter: "all",
    usersSubTab: "users",
    userSearch: "",
    overview: null,
    projects: [],
    directory: [],
    pricing: [],
    users: [],
    teams: [],
    sessions: [],
    sessionsActiveOnly: true,
    models: [],
    auditLogs: [],
    auditTotal: 0,
    auditOffset: 0,
    auditLimit: 25,
    auditFilters: { project_id: "", user_id: "", model: "", status: "", q: "" },
    events: [],
    eventsTotal: 0,
    stats: null,
    health: null,
    toast: null
  };

  function isAdmin() {
    return Boolean(state.user && (state.user.is_admin || state.user.role === "admin"));
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var val = attrs[k];
        if (val === undefined || val === null || k === "style") continue;
        if (k === "className") node.className = String(val);
        else if (k === "textContent") node.textContent = String(val);
        else if (k === "value") node.value = String(val);
        else if (k === "checked") node.checked = Boolean(val);
        else if (k === "disabled") { if (val) node.disabled = true; }
        else if (k === "required") { if (val) node.required = true; }
        else if (k === "autofocus") { if (val) node.setAttribute("autofocus", ""); }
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
        if (child === null || child === undefined || child === false) continue;
        if (typeof child === "string" || typeof child === "number") {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      }
    }
    return node;
  }

  function svgEl(tag, attrs, children) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var val = attrs[k];
        if (val === undefined || val === null || k === "style") continue;
        if (k === "className") node.setAttribute("class", String(val));
        else if (k === "textContent") node.textContent = String(val);
        else node.setAttribute(k, String(val));
      }
    }
    if (children !== undefined) {
      var arr = Array.isArray(children) ? children : [children];
      for (var i = 0; i < arr.length; i++) {
        var child = arr[i];
        if (child === null || child === undefined || child === false) continue;
        if (typeof child === "string" || typeof child === "number") {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      }
    }
    return node;
  }

  function makeNavIcon(name) {
    var paths = [];
    if (name === "overview") {
      paths = [
        svgEl("rect", { x: "3", y: "3", width: "7", height: "7", rx: "1.5" }),
        svgEl("rect", { x: "14", y: "3", width: "7", height: "7", rx: "1.5" }),
        svgEl("rect", { x: "3", y: "14", width: "7", height: "7", rx: "1.5" }),
        svgEl("rect", { x: "14", y: "14", width: "7", height: "7", rx: "1.5" })
      ];
    } else if (name === "projects") {
      paths = [
        svgEl("path", { d: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" })
      ];
    } else if (name === "users") {
      paths = [
        svgEl("circle", { cx: "9", cy: "8", r: "3.5" }),
        svgEl("path", { d: "M3 19a6 6 0 0 1 12 0" }),
        svgEl("circle", { cx: "17", cy: "9", r: "2.5" }),
        svgEl("path", { d: "M16 14.5a4.5 4.5 0 0 1 5 4.5" })
      ];
    } else if (name === "sessions") {
      paths = [
        svgEl("circle", { cx: "8.5", cy: "11.5", r: "4" }),
        svgEl("path", { d: "M12.5 11.5H21m-3 0v3m-3-3v2" })
      ];
    } else if (name === "models") {
      paths = [
        svgEl("path", { d: "M4 6h16M4 12h16M4 18h16" }),
        svgEl("circle", { cx: "9", cy: "6", r: "2" }),
        svgEl("circle", { cx: "15", cy: "12", r: "2" }),
        svgEl("circle", { cx: "11", cy: "18", r: "2" })
      ];
    } else if (name === "audit") {
      paths = [
        svgEl("path", { d: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" }),
        svgEl("path", { d: "M9.5 12.2l1.8 1.8 3.6-3.8" })
      ];
    } else if (name === "events") {
      paths = [
        svgEl("circle", { cx: "12", cy: "12", r: "9" }),
        svgEl("path", { d: "M12 7v5l3 2" })
      ];
    } else if (name === "external") {
      paths = [
        svgEl("path", { d: "M14 5h5v5M10 14L19 5M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" })
      ];
    } else if (name === "menu") {
      paths = [
        svgEl("path", { d: "M4 7h16M4 12h16M4 17h16" })
      ];
    }
    return svgEl("svg", { className: "nav-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, paths);
  }

  function initialsOf(nameOrEmail) {
    var s = String(nameOrEmail || "?").trim();
    if (!s) return "?";
    var parts = s.split(/[\\s@._-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return s.slice(0, 2).toUpperCase();
  }

  function fmtMoney(val, digits) {
    var n = Number(val || 0);
    if (!Number.isFinite(n)) return "$0.00";
    if (digits !== undefined) return "$" + n.toFixed(digits);
    if (n === 0) return "$0.00";
    if (n < 0.01) return "$" + n.toFixed(5);
    if (n < 1) return "$" + n.toFixed(4);
    return "$" + n.toFixed(2);
  }

  function fmtCompact(val) {
    var n = Number(val || 0);
    if (!Number.isFinite(n)) return "0";
    if (n >= 1000000) return (n / 1000000).toFixed(2) + "M";
    if (n >= 1000) return (n / 1000).toFixed(1) + "K";
    return n.toLocaleString();
  }

  function fmtDate(iso) {
    if (!iso) return "-";
    try { return new Date(iso).toLocaleString(); } catch (e) { return String(iso); }
  }

  function budgetTone(pct) {
    if (pct === null || pct === undefined) return "ok";
    if (pct >= 100) return "bad";
    if (pct >= 80) return "warn";
    return "ok";
  }

  function renderProgressBarSvg(pct, tone) {
    var clamped = Math.max(0, Math.min(100, Number(pct || 0)));
    var cls = "chart-bar-" + (tone || "ok");
    return svgEl("svg", {
      className: "progress-svg",
      viewBox: "0 0 100 8",
      preserveAspectRatio: "none",
      role: "img",
      "aria-label": clamped.toFixed(1) + "%"
    }, [
      svgEl("rect", { x: "0", y: "0", width: "100", height: "8", rx: "4", className: "chart-bar-track" }),
      clamped > 0 ? svgEl("rect", { x: "0", y: "0", width: String(Math.max(2, clamped)), height: "8", rx: "4", className: cls }) : null
    ]);
  }

  function renderMiniShareBar(pct) {
    var clamped = Math.max(0, Math.min(100, Number(pct || 0)));
    return el("span", { className: "mini-share-wrap" }, [
      svgEl("svg", {
        className: "mini-share-svg",
        viewBox: "0 0 100 7",
        preserveAspectRatio: "none",
        "aria-hidden": "true"
      }, [
        svgEl("rect", { x: "0", y: "0", width: "100", height: "7", rx: "3.5", className: "chart-bar-track" }),
        clamped > 0 ? svgEl("rect", { x: "0", y: "0", width: String(Math.max(3, clamped)), height: "7", rx: "3.5", className: "chart-bar-primary" }) : null
      ]),
      el("span", { className: "mono", textContent: clamped.toFixed(1) + "%" })
    ]);
  }

  function renderDailyChartSvg(daily, metric) {
    var pts = Array.isArray(daily) ? daily : [];
    if (pts.length === 0) {
      return el("div", { className: "empty-state" }, [el("span", { textContent: t("no_data") })]);
    }
    var W = 560;
    var H = 196;
    var padL = 52;
    var padR = 14;
    var padT = 16;
    var padB = 28;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var values = pts.map(function(p) { return metric === "cost" ? Number(p.cost_usd || 0) : Number(p.requests || 0); });
    var maxVal = 0;
    for (var i = 0; i < values.length; i++) {
      if (values[i] > maxVal) maxVal = values[i];
    }
    var scaleMax = maxVal > 0 ? maxVal * 1.12 : 1;

    var nodes = [];
    var gridSteps = [0, 0.5, 1];
    gridSteps.forEach(function(step) {
      var y = padT + plotH - step * plotH;
      var labelVal = step * scaleMax;
      var labelTxt = metric === "cost"
        ? (scaleMax < 0.1 ? "$" + labelVal.toFixed(3) : "$" + labelVal.toFixed(2))
        : String(Math.round(labelVal));
      nodes.push(svgEl("line", { x1: String(padL), y1: String(y.toFixed(1)), x2: String(W - padR), y2: String(y.toFixed(1)), className: "chart-grid-line" }));
      nodes.push(svgEl("text", { x: String(padL - 8), y: String((y + 4).toFixed(1)), "text-anchor": "end", className: "chart-axis-text", textContent: labelTxt }));
    });

    var slotW = plotW / Math.max(1, pts.length);
    var barW = Math.max(3, Math.min(28, slotW * 0.68));
    var barCls = metric === "cost" ? "chart-bar-primary" : "chart-bar-accent";

    for (var idx = 0; idx < pts.length; idx++) {
      var p = pts[idx];
      var v = values[idx];
      var bh = maxVal > 0 ? Math.max(v > 0 ? 3 : 0, (v / scaleMax) * plotH) : 0;
      var bx = padL + idx * slotW + (slotW - barW) / 2;
      var by = padT + plotH - bh;
      var tip = p.day + " — " + fmtMoney(p.cost_usd) + " | " + p.requests + " req | " + fmtCompact(p.tokens) + " tok" + (p.errors > 0 ? " | " + p.errors + " err" : "");
      if (bh > 0) {
        nodes.push(svgEl("rect", {
          x: bx.toFixed(1),
          y: by.toFixed(1),
          width: barW.toFixed(1),
          height: bh.toFixed(1),
          rx: "3",
          className: barCls
        }, [svgEl("title", null, tip)]));
      } else {
        nodes.push(svgEl("rect", {
          x: bx.toFixed(1),
          y: String((padT + plotH - 1.5).toFixed(1)),
          width: barW.toFixed(1),
          height: "1.5",
          rx: "1",
          className: "chart-bar-track"
        }, [svgEl("title", null, tip)]));
      }
    }

    var tickCount = Math.min(6, pts.length);
    var stepIdx = tickCount <= 1 ? 1 : (pts.length - 1) / (tickCount - 1);
    var used = {};
    for (var tk = 0; tk < tickCount; tk++) {
      var di = Math.round(tk * stepIdx);
      if (used[di] || !pts[di]) continue;
      used[di] = true;
      var tx = padL + di * slotW + slotW / 2;
      var dayLabel = String(pts[di].day || "").slice(5);
      nodes.push(svgEl("text", { x: tx.toFixed(1), y: String(H - 8), "text-anchor": "middle", className: "chart-axis-text", textContent: dayLabel }));
    }

    return svgEl("svg", { className: "chart-svg", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": t("chart_daily_trend") }, nodes);
  }

  function showToast(msg, isError) {
    state.toast = msg ? { msg: msg, isError: Boolean(isError) } : null;
    var area = document.getElementById("admin-alert");
    if (!area) return;
    if (!state.toast) {
      area.className = "hidden";
      area.textContent = "";
      return;
    }
    area.className = state.toast.isError ? "alert alert-error" : "alert alert-success";
    area.replaceChildren(
      el("span", { textContent: state.toast.msg }),
      el("button", { type: "button", className: "btn-sm btn-ghost", textContent: t("close"), onClick: function() { showToast(""); } })
    );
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

  function bindLightDismiss(dlg) {
    if (!dlg || dlg.dataset.lightDismissBound === "1") return;
    dlg.dataset.lightDismissBound = "1";
    var startedOutside = false;
    function isOutside(e) {
      var rect = dlg.getBoundingClientRect();
      return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
    }
    dlg.addEventListener("pointerdown", function(e) {
      startedOutside = e.target === dlg && isOutside(e);
    });
    dlg.addEventListener("pointerup", function(e) {
      if (startedOutside && e.target === dlg && isOutside(e) && dlg.open) {
        dlg.close("dismiss");
      }
      startedOutside = false;
    });
  }

  function openDialog(title, contentEl) {
    var dlg = document.getElementById("admin-dialog");
    if (!dlg) return;
    bindLightDismiss(dlg);
    dlg.replaceChildren(
      el("div", { className: "dialog-head" }, [
        el("h2", { id: "dialog-title", className: "dialog-title", textContent: title }),
        el("button", { type: "button", className: "btn-sm btn-ghost", textContent: t("close"), onClick: function() { dlg.close(); } })
      ]),
      contentEl
    );
    dlg.showModal();
    return dlg;
  }

  function closeNavDrawer() {
    var drawer = document.getElementById("nav-drawer");
    if (drawer && drawer.open) drawer.close();
  }

  function navigateTo(tab, projectId) {
    state.activeTab = tab;
    if (projectId !== undefined) {
      state.selectedProjectId = projectId;
      state.projectDetail = null;
    } else if (tab !== "projects") {
      state.selectedProjectId = null;
      state.projectDetail = null;
    }
    closeNavDrawer();
    renderRoot();
    if (tab === "projects" && state.selectedProjectId) {
      loadProjectDetail(state.selectedProjectId).then(renderRoot);
    }
  }

  function renderSidebarNode(inDrawer) {
    var admin = isAdmin();
    var navGroups = [];

    navGroups.push({
      label: t("nav_group_analytics"),
      items: [
        { id: "overview", icon: "overview", label: t("tab_overview") },
        { id: "projects", icon: "projects", label: t("tab_projects"), count: state.projects.length }
      ]
    });

    if (admin) {
      navGroups.push({
        label: t("nav_group_gov"),
        items: [
          { id: "users", icon: "users", label: t("tab_users"), count: state.users.length },
          { id: "sessions", icon: "sessions", label: t("tab_sessions"), count: state.stats ? state.stats.active_sessions : null },
          { id: "models", icon: "models", label: t("tab_models"), count: state.models.length }
        ]
      });
    }

    var obsItems = [{ id: "audit", icon: "audit", label: t("tab_audit") }];
    if (admin) obsItems.push({ id: "events", icon: "events", label: t("tab_events") });
    navGroups.push({ label: t("nav_group_obs"), items: obsItems });

    var roleLabel = admin ? t("role_admin") : t("role_manager");
    var roleSubtitle = admin ? t("console_admin") : t("console_manager");

    return el("aside", { className: "sidebar", "aria-label": "Primary Navigation" }, [
      el("div", { className: "sidebar-brand" }, [
        el("span", { className: "brand-mark", "aria-hidden": "true", textContent: "CV" }),
        el("div", { className: "sidebar-brand-text" }, [
          el("span", { className: "sidebar-brand-name", textContent: t("brand") }),
          el("span", { className: "sidebar-brand-role", textContent: roleSubtitle })
        ]),
        inDrawer
          ? el("button", { type: "button", className: "btn-sm btn-ghost", textContent: t("close"), onClick: closeNavDrawer })
          : null
      ]),
      el("nav", { className: "sidebar-nav" }, navGroups.map(function(grp) {
        return el("div", { className: "nav-group" }, [
          el("div", { className: "nav-group-label", textContent: grp.label })
        ].concat(grp.items.map(function(item) {
          var isCur = state.activeTab === item.id;
          return el("button", {
            type: "button",
            className: "nav-item",
            "aria-current": isCur ? "page" : null,
            onClick: function() { navigateTo(item.id, null); }
          }, [
            makeNavIcon(item.icon),
            el("span", { className: "nav-item-label", textContent: item.label }),
            item.count !== undefined && item.count !== null ? el("span", { className: "nav-count", textContent: String(item.count) }) : null
          ]);
        })));
      })),
      el("div", { className: "sidebar-footer" }, [
        state.langfuseUrl
          ? el("a", {
              href: state.langfuseUrl,
              target: "_blank",
              rel: "noopener noreferrer",
              className: "btn btn-sm btn-block"
            }, [makeNavIcon("external"), el("span", { textContent: t("open_langfuse") })])
          : null,
        el("div", { className: "user-tile" }, [
          el("span", { className: admin ? "avatar" : "avatar avatar-accent", "aria-hidden": "true", textContent: initialsOf(state.user.name || state.user.email) }),
          el("div", { className: "user-tile-info" }, [
            el("div", { className: "user-tile-name", textContent: state.user.name || state.user.email }),
            el("div", { className: "user-tile-email", textContent: state.user.email })
          ]),
          el("span", { className: admin ? "badge badge-primary" : "badge badge-accent", textContent: roleLabel })
        ]),
        el("button", {
          type: "button",
          className: "btn-sm btn-danger btn-block",
          textContent: t("sign_out"),
          onClick: async function() {
            closeNavDrawer();
            try { await apiFetch("/admin/logout", { method: "POST" }); } catch (e) {}
            state.user = null;
            state.csrfToken = "";
            state.selectedProjectId = null;
            state.projectDetail = null;
            renderRoot();
          }
        })
      ])
    ]);
  }

  function renderHeaderBar() {
    var titleText = t("tab_" + state.activeTab);
    if (state.activeTab === "projects" && state.selectedProjectId && state.projectDetail) {
      titleText = state.projectDetail.project.code + " · " + state.projectDetail.project.name;
    }

    var showPeriods = state.activeTab === "overview" || state.activeTab === "projects";
    var periods = [
      { days: 7, label: t("period_7") },
      { days: 14, label: t("period_14") },
      { days: 30, label: t("period_30") },
      { days: 0, label: t("period_all") }
    ];

    var litellmOk = state.health && state.health.litellm === "ok";

    return el("header", { className: "console-header" }, [
      el("div", { className: "header-left" }, [
        el("button", {
          type: "button",
          className: "btn-sm mobile-menu-btn",
          "aria-label": t("menu"),
          onClick: function() {
            var drawer = document.getElementById("nav-drawer");
            if (!drawer) return;
            bindLightDismiss(drawer);
            drawer.replaceChildren(renderSidebarNode(true));
            drawer.showModal();
          }
        }, [makeNavIcon("menu"), el("span", { textContent: t("menu") })]),
        el("h1", { className: "header-title", textContent: titleText })
      ]),
      el("div", { className: "header-right" }, [
        showPeriods
          ? el("div", { className: "period-pills", role: "group", "aria-label": "Time Period" }, periods.map(function(p) {
              return el("button", {
                type: "button",
                className: "period-pill",
                "aria-pressed": state.days === p.days ? "true" : "false",
                textContent: p.label,
                onClick: async function() {
                  if (state.days === p.days) return;
                  state.days = p.days;
                  await refreshAnalytics();
                  renderRoot();
                }
              });
            }))
          : null,
        state.health
          ? el("span", { className: "health-pill" }, [
              el("span", { className: litellmOk ? "health-dot health-dot-ok" : "health-dot", "aria-hidden": "true" }),
              el("span", { textContent: litellmOk ? t("litellm_ok") : t("litellm_degraded") })
            ])
          : null,
        el("button", { type: "button", className: "btn-sm", textContent: t("refresh"), onClick: refreshAll }),
        el("button", { type: "button", className: "btn-sm", textContent: t("lang_btn"), onClick: function() { applyLang(LANG === "en" ? "vi" : "en"); } }),
        el("button", { type: "button", className: "btn-sm", textContent: t("theme_btn"), onClick: toggleTheme })
      ])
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
      autofocus: true,
      required: true
    });
    var pwInput = el("input", {
      id: "admin-password",
      name: "password",
      type: "password",
      autocomplete: "current-password",
      required: true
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
          state.langfuseUrl = res.langfuse_url || null;
          state.activeTab = "overview";
          state.selectedProjectId = null;
          await refreshAll();
        } catch (err) {
          errBox.className = "alert alert-error";
          errBox.textContent = err.message;
        } finally {
          submitBtn.disabled = false;
        }
      }
    }, [
      el("div", { className: "field" }, [el("label", { for: "admin-email", textContent: t("email") }), emailInput]),
      el("div", { className: "field" }, [el("label", { for: "admin-password", textContent: t("password") }), pwInput]),
      submitBtn
    ]);

    return el("div", null, [
      el("header", { className: "topbar" }, [
        el("div", { className: "brand-wrap" }, [
          el("span", { className: "brand-mark", "aria-hidden": "true", textContent: "CV" }),
          el("span", { textContent: t("brand") + " · " + t("console_admin") })
        ]),
        el("div", { className: "controls-row" }, [
          el("button", { type: "button", className: "btn-sm", textContent: t("lang_btn"), onClick: function() { applyLang(LANG === "en" ? "vi" : "en"); } }),
          el("button", { type: "button", className: "btn-sm", textContent: t("theme_btn"), onClick: toggleTheme })
        ])
      ]),
      el("main", { className: "auth-shell" }, [
        el("section", { className: "card" }, [
          el("div", { className: "login-brand-head" }, [
            el("span", { className: "brand-mark", "aria-hidden": "true", textContent: "CV" }),
            el("div", null, [
              el("h1", { textContent: t("sign_in_title") }),
              el("div", { className: "muted", textContent: t("sign_in_sub") })
            ])
          ]),
          errBox,
          form,
          el("div", { className: "login-role-note", textContent: t("sign_in_role_note") })
        ])
      ])
    ]);
  }

  function makeKpiCard(label, value, subNodes, primary) {
    return el("div", { className: primary ? "kpi-card kpi-card-primary" : "kpi-card" }, [
      el("div", { className: "kpi-label", textContent: label }),
      el("div", { className: "kpi-value", textContent: String(value) }),
      subNodes ? el("div", { className: "kpi-sub" }, subNodes) : null
    ]);
  }

  function renderPricingCallout(tokens, costUsd) {
    if (!(tokens > 0 && costUsd === 0)) return null;
    var admin = isAdmin();
    return el("div", { className: "alert alert-info" }, [
      el("span", { textContent: admin ? t("pricing_callout_admin") : t("pricing_callout_mgr") }),
      admin
        ? el("button", {
            type: "button",
            className: "btn-primary btn-sm",
            textContent: t("configure_pricing"),
            onClick: function() { navigateTo("models", null); }
          })
        : null
    ]);
  }

  function renderModelBreakdownTable(models) {
    var rows = Array.isArray(models) ? models : [];
    var tbody = el("tbody", null, rows.length === 0
      ? [el("tr", null, [el("td", { colspan: "7", className: "muted", textContent: t("no_data") })])]
      : rows.map(function(m) {
          var okCls = m.success_rate >= 95 ? "badge badge-ok" : (m.success_rate >= 80 ? "badge badge-warn" : "badge badge-bad");
          return el("tr", null, [
            el("td", { className: "mono", textContent: m.model }),
            el("td", { className: "num", textContent: m.requests.toLocaleString() }),
            el("td", { className: "num mono", textContent: fmtCompact(m.prompt_tokens) + " / " + fmtCompact(m.completion_tokens) }),
            el("td", { className: "num mono", textContent: fmtMoney(m.cost_usd) }),
            el("td", null, [renderMiniShareBar(m.cost_share_pct)]),
            el("td", null, [el("span", { className: okCls, textContent: m.success_rate.toFixed(1) + "%" })]),
            el("td", { className: "num mono", textContent: m.avg_latency_ms.toLocaleString() + " ms" })
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("div", null, [
          el("h2", { className: "panel-title", textContent: t("models_breakdown") }),
          el("p", { className: "panel-sub", textContent: t("models_breakdown_sub") })
        ])
      ]),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("models_breakdown") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_model_name") }),
              el("th", { className: "num", textContent: t("col_requests") }),
              el("th", { className: "num", textContent: t("col_tokens") }),
              el("th", { className: "num", textContent: t("col_cost") }),
              el("th", { textContent: t("col_share") }),
              el("th", { textContent: t("col_success") }),
              el("th", { className: "num", textContent: t("col_latency") })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function renderDailyTrendCard(daily) {
    return el("div", { className: "chart-card" }, [
      el("div", { className: "panel-header" }, [
        el("div", null, [
          el("h2", { className: "panel-title", textContent: t("chart_daily_trend") }),
          el("p", { className: "panel-sub", textContent: t("chart_daily_trend_sub") })
        ]),
        el("div", { className: "period-pills", role: "group" }, [
          el("button", {
            type: "button",
            className: "period-pill",
            "aria-pressed": state.chartMetric === "cost" ? "true" : "false",
            textContent: t("metric_cost"),
            onClick: function() { state.chartMetric = "cost"; renderRoot(); }
          }),
          el("button", {
            type: "button",
            className: "period-pill",
            "aria-pressed": state.chartMetric === "requests" ? "true" : "false",
            textContent: t("metric_requests"),
            onClick: function() { state.chartMetric = "requests"; renderRoot(); }
          })
        ])
      ]),
      renderDailyChartSvg(daily, state.chartMetric)
    ]);
  }

  function renderOverviewTab() {
    var ov = state.overview;
    if (!ov) return el("div", { className: "panel", textContent: "..." });

    var budgetPct = ov.total_budget_usd > 0 ? Math.round((ov.total_cost_usd / ov.total_budget_usd) * 1000) / 10 : null;
    var spendSub = [];
    if (ov.total_budget_usd > 0) {
      spendSub.push(el("span", { className: "badge badge-" + budgetTone(budgetPct), textContent: budgetPct.toFixed(1) + "% " + t("kpi_budget_used") }));
      spendSub.push(el("span", { textContent: fmtMoney(ov.total_budget_usd, 2) }));
    } else {
      spendSub.push(el("span", { textContent: t("kpi_no_budget") }));
    }
    if (ov.unassigned_cost_usd > 0) {
      spendSub.push(el("span", { textContent: "· " + fmtMoney(ov.unassigned_cost_usd) + " " + t("kpi_unassigned") }));
    }

    var reqRateCls = ov.success_rate >= 95 ? "badge badge-ok" : (ov.success_rate >= 80 ? "badge badge-warn" : "badge badge-bad");

    var projectSpendCard;
    if (ov.projects.length === 0) {
      projectSpendCard = el("div", { className: "chart-card" }, [
        el("div", { className: "panel-header" }, [
          el("div", null, [
            el("h2", { className: "panel-title", textContent: t("chart_project_spend") }),
            el("p", { className: "panel-sub", textContent: t("chart_project_spend_sub") })
          ])
        ]),
        el("div", { className: "empty-state" }, [
          el("p", { className: "empty-title", textContent: t("no_projects_title") }),
          el("span", { textContent: isAdmin() ? t("no_projects_desc_admin") : t("no_projects_desc_mgr") }),
          isAdmin()
            ? el("button", { type: "button", className: "btn-primary btn-sm", textContent: t("create_project"), onClick: function() { openProjectDialog(null); } })
            : null
        ])
      ]);
    } else {
      var topProjects = ov.projects.slice(0, 7);
      var maxCost = 0;
      topProjects.forEach(function(p) { if (p.cost_usd > maxCost) maxCost = p.cost_usd; });
      projectSpendCard = el("div", { className: "chart-card" }, [
        el("div", { className: "panel-header" }, [
          el("div", null, [
            el("h2", { className: "panel-title", textContent: t("chart_project_spend") }),
            el("p", { className: "panel-sub", textContent: t("chart_project_spend_sub") })
          ]),
          el("button", { type: "button", className: "btn-sm", textContent: t("tab_projects"), onClick: function() { navigateTo("projects", null); } })
        ]),
        el("div", { className: "bar-list" }, topProjects.map(function(p) {
          var pct = p.budget_utilization_pct !== null
            ? p.budget_utilization_pct
            : (maxCost > 0 ? (p.cost_usd / maxCost) * 100 : (p.requests > 0 ? 15 : 0));
          var tone = p.budget_utilization_pct !== null ? budgetTone(p.budget_utilization_pct) : "ok";
          var metaText = p.budget_usd !== null
            ? fmtMoney(p.cost_usd) + " / " + fmtMoney(p.budget_usd, 2) + " (" + Number(p.budget_utilization_pct || 0).toFixed(1) + "%)"
            : fmtMoney(p.cost_usd) + " · " + p.requests + " req";
          return el("button", {
            type: "button",
            className: "bar-row bar-row-clickable",
            onClick: function() { navigateTo("projects", p.id); }
          }, [
            el("div", { className: "bar-row-top" }, [
              el("span", { className: "bar-row-name" }, [
                el("span", { className: "project-code", textContent: p.code }),
                el("span", { textContent: p.name })
              ]),
              el("span", { className: "bar-row-meta", textContent: metaText })
            ]),
            renderProgressBarSvg(pct, tone),
            el("div", { className: "bar-row-meta", textContent: (p.manager_name || t("unassigned_manager")) + " · " + p.member_count + " " + t("members_count") + " · " + fmtMoney(p.avg_cost_per_request) + "/req" })
          ]);
        }))
      ]);
    }

    return el("div", null, [
      renderPricingCallout(ov.total_tokens, ov.total_cost_usd),
      el("div", { className: "kpi-grid spacer-bottom" }, [
        makeKpiCard(t("kpi_total_spend"), fmtMoney(ov.total_cost_usd), spendSub, true),
        makeKpiCard(t("kpi_requests"), ov.total_requests.toLocaleString(), [
          el("span", { className: reqRateCls, textContent: ov.success_rate.toFixed(1) + "% " + t("kpi_success_rate") }),
          el("span", { textContent: fmtMoney(ov.avg_cost_per_request) + "/req" })
        ]),
        makeKpiCard(t("kpi_tokens"), fmtCompact(ov.total_tokens), [
          el("span", { className: "mono", textContent: fmtCompact(ov.prompt_tokens) + " in / " + fmtCompact(ov.completion_tokens) + " out" }),
          el("span", { textContent: "· " + ov.avg_latency_ms.toLocaleString() + " ms " + t("kpi_avg_latency") })
        ]),
        makeKpiCard(t("kpi_scope"), ov.active_projects + " / " + ov.total_projects, [
          el("span", { textContent: t("kpi_active_projects") }),
          el("span", { className: ov.total_secrets_masked > 0 ? "badge badge-warn" : "badge", textContent: ov.total_secrets_masked + " " + t("kpi_secrets_masked") })
        ])
      ]),
      el("div", { className: "charts-grid spacer-bottom" }, [
        projectSpendCard,
        renderDailyTrendCard(ov.daily)
      ]),
      renderModelBreakdownTable(ov.models)
    ]);
  }

  function openProjectDialog(existing) {
    var isEdit = Boolean(existing);
    var admin = isAdmin();
    var codeIn = el("input", { type: "text", required: true, placeholder: "CORE-APP", value: existing ? existing.code : "", disabled: !admin });
    var nameIn = el("input", { type: "text", required: true, placeholder: "Core Platform AI", value: existing ? existing.name : "", disabled: !admin });
    var descIn = el("textarea", { placeholder: "Project scope and AI cost objective...", value: existing ? existing.description : "" });
    var budgetIn = el("input", { type: "number", step: "0.01", min: "0", placeholder: "100.00", value: existing && existing.budget_usd !== null ? existing.budget_usd : "", disabled: !admin });
    var modelsIn = el("input", { type: "text", placeholder: "qwen4-35b-a3b (blank = all)", value: existing && existing.allowed_models ? existing.allowed_models.join(", ") : "", disabled: !admin });

    var mgrSel = el("select", { disabled: !admin }, [
      el("option", { value: "", textContent: "-- " + t("unassigned_manager") + " --" })
    ].concat(state.directory.filter(function(u) { return u.status === "active"; }).map(function(u) {
      return el("option", { value: u.id, textContent: u.name + " (" + u.email + ") [" + u.role + "]" });
    })));
    mgrSel.value = (existing && existing.manager_user_id) || "";

    var statusSel = el("select", { disabled: !admin }, [
      el("option", { value: "active", textContent: t("filter_active") }),
      el("option", { value: "archived", textContent: t("filter_archived") })
    ]);
    statusSel.value = existing ? existing.status : "active";

    var memberCheckboxes = [];
    var memberPicker = null;
    if (!isEdit && admin) {
      var listNodes = state.directory.filter(function(u) { return u.status === "active"; }).map(function(u) {
        var cb = el("input", { type: "checkbox", value: u.id });
        memberCheckboxes.push(cb);
        return el("label", { className: "checkbox-row" }, [
          cb,
          el("span", { textContent: u.name + " (" + u.email + ")" })
        ]);
      });
      memberPicker = el("div", { className: "field" }, [
        el("label", { textContent: t("project_members_pick") }),
        el("div", { className: "checkbox-list" }, listNodes.length ? listNodes : [el("span", { className: "muted", textContent: t("no_data") })])
      ]);
    }

    var errEl = el("div", { className: "hidden", role: "alert" });
    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        try {
          if (isEdit) {
            var patchPayload = admin
              ? {
                  code: codeIn.value.trim().toUpperCase(),
                  name: nameIn.value.trim(),
                  description: descIn.value.trim(),
                  manager_user_id: mgrSel.value || null,
                  status: statusSel.value,
                  budget_usd: budgetIn.value === "" ? null : Number(budgetIn.value),
                  allowed_models: modelsIn.value.split(",").map(function(s) { return s.trim(); }).filter(Boolean)
                }
              : { description: descIn.value.trim() };
            await apiFetch("/admin/api/projects/" + encodeURIComponent(existing.id), {
              method: "PATCH",
              body: JSON.stringify(patchPayload)
            });
          } else {
            var picked = memberCheckboxes.filter(function(c) { return c.checked; }).map(function(c) { return c.value; });
            await apiFetch("/admin/api/projects", {
              method: "POST",
              body: JSON.stringify({
                code: codeIn.value.trim().toUpperCase(),
                name: nameIn.value.trim(),
                description: descIn.value.trim(),
                manager_user_id: mgrSel.value || null,
                status: statusSel.value,
                budget_usd: budgetIn.value === "" ? null : Number(budgetIn.value),
                allowed_models: modelsIn.value.split(",").map(function(s) { return s.trim(); }).filter(Boolean),
                member_user_ids: picked
              })
            });
          }
          document.getElementById("admin-dialog").close();
          showToast(t("toast_saved"), false);
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      admin
        ? el("div", { className: "field-grid-2" }, [
            el("div", { className: "field" }, [el("label", { textContent: t("project_code") }), codeIn]),
            el("div", { className: "field" }, [el("label", { textContent: t("project_status") }), statusSel])
          ])
        : null,
      admin ? el("div", { className: "field" }, [el("label", { textContent: t("project_name") }), nameIn]) : null,
      el("div", { className: "field" }, [el("label", { textContent: t("project_desc") }), descIn]),
      admin ? el("div", { className: "field" }, [el("label", { textContent: t("project_manager_label") + " (1 PM)" }), mgrSel]) : null,
      admin
        ? el("div", { className: "field-grid-2" }, [
            el("div", { className: "field" }, [el("label", { textContent: t("project_budget") }), budgetIn]),
            el("div", { className: "field" }, [el("label", { textContent: t("col_models") }), modelsIn])
          ])
        : null,
      memberPicker,
      el("div", { className: "btn-group" }, [
        el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
      ])
    ]);

    openDialog(isEdit ? t("edit_project") + ": " + existing.name : t("create_project"), form);
  }

  function openAddMemberDialog(detail) {
    var existingIds = {};
    (detail.members || []).forEach(function(m) { existingIds[m.user_id] = true; });
    var candidates = state.directory.filter(function(u) { return !existingIds[u.id]; });

    var userSel = el("select", { required: true }, [
      el("option", { value: "", textContent: "-- " + t("select_user") + " --" })
    ].concat(candidates.map(function(u) {
      return el("option", { value: u.id, textContent: u.name + " (" + u.email + ") [" + u.role + "]" });
    })));
    var defCheck = el("input", { type: "checkbox", checked: true });
    var errEl = el("div", { className: "hidden", role: "alert" });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        if (!userSel.value) return;
        try {
          await apiFetch("/admin/api/projects/" + encodeURIComponent(detail.project.id) + "/members", {
            method: "POST",
            body: JSON.stringify({ user_id: userSel.value, set_as_default: defCheck.checked })
          });
          document.getElementById("admin-dialog").close();
          showToast(t("toast_member_added"), false);
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      el("div", { className: "field" }, [el("label", { textContent: t("select_user") }), userSel]),
      el("div", { className: "field" }, [
        el("label", { className: "checkbox-row" }, [defCheck, el("span", { textContent: t("set_as_default_label") })])
      ]),
      el("div", { className: "btn-group" }, [
        el("button", { type: "submit", className: "btn-primary", disabled: candidates.length === 0, textContent: t("add_member") })
      ])
    ]);

    openDialog(t("add_member") + " · " + detail.project.code, form);
  }

  function renderProjectDetailView() {
    var d = state.projectDetail;
    if (!d) return el("div", { className: "panel", textContent: "..." });
    var p = d.project;
    var admin = isAdmin();
    var tone = budgetTone(p.budget_utilization_pct);
    var exportHref = "/admin/api/projects/" + encodeURIComponent(p.id) + "/export.csv?days=" + encodeURIComponent(String(state.days));

    var membersBody = el("tbody", null, d.members.length === 0
      ? [el("tr", null, [el("td", { colspan: "9", className: "muted", textContent: t("no_data") })])]
      : d.members.map(function(m) {
          var okCls = m.requests === 0 ? "badge" : (m.success_rate >= 95 ? "badge badge-ok" : (m.success_rate >= 80 ? "badge badge-warn" : "badge badge-bad"));
          return el("tr", null, [
            el("td", null, [
              el("div", { className: "member-cell" }, [
                el("span", { className: m.is_manager ? "avatar avatar-accent" : "avatar", "aria-hidden": "true", textContent: initialsOf(m.name || m.email) }),
                el("div", null, [
                  el("div", { className: "member-name-row" }, [
                    el("span", { textContent: m.name }),
                    m.is_manager ? el("span", { className: "badge badge-accent", textContent: t("role_manager") }) : null,
                    m.is_default_project ? el("span", { className: "badge badge-primary", textContent: t("default_badge") }) : null
                  ]),
                  el("div", { className: "member-email mono", textContent: m.email })
                ])
              ])
            ]),
            el("td", { className: "num" }, [
              el("span", { className: "mono", textContent: m.requests.toLocaleString() + " " }),
              m.requests > 0 ? el("span", { className: okCls, textContent: m.success_rate.toFixed(0) + "%" }) : null
            ]),
            el("td", { className: "num mono", textContent: fmtCompact(m.prompt_tokens) + " / " + fmtCompact(m.completion_tokens) }),
            el("td", { className: "num mono", textContent: fmtMoney(m.cost_usd) }),
            el("td", null, [renderMiniShareBar(m.cost_share_pct)]),
            el("td", { className: "num mono", textContent: fmtMoney(m.avg_cost_per_request) }),
            el("td", { className: "num mono", textContent: m.avg_latency_ms > 0 ? m.avg_latency_ms.toLocaleString() + " ms" : "-" }),
            el("td", { className: "num" }, [
              el("span", { className: m.secrets_masked > 0 ? "badge badge-warn" : "badge", textContent: String(m.secrets_masked) })
            ]),
            el("td", null, [
              el("div", { className: "btn-group" }, [
                !m.is_default_project
                  ? el("button", {
                      type: "button",
                      className: "btn-sm",
                      textContent: t("set_default_project"),
                      onClick: async function() {
                        try {
                          await apiFetch("/admin/api/projects/" + encodeURIComponent(p.id) + "/members", {
                            method: "POST",
                            body: JSON.stringify({ user_id: m.user_id, set_as_default: true })
                          });
                          showToast(t("toast_default_updated"), false);
                          await refreshAll();
                        } catch (err) { showToast(err.message, true); }
                      }
                    })
                  : null,
                !m.is_manager
                  ? el("button", {
                      type: "button",
                      className: "btn-sm btn-danger",
                      textContent: t("remove_member"),
                      onClick: async function() {
                        if (!confirm(t("confirm_remove_member"))) return;
                        try {
                          await apiFetch("/admin/api/projects/" + encodeURIComponent(p.id) + "/members/" + encodeURIComponent(m.user_id), { method: "DELETE" });
                          showToast(t("toast_member_removed"), false);
                          await refreshAll();
                        } catch (err) { showToast(err.message, true); }
                      }
                    })
                  : el("span", { className: "muted", textContent: "-" })
              ])
            ])
          ]);
        })
    );

    return el("div", null, [
      renderPricingCallout(p.total_tokens, p.cost_usd),
      el("div", { className: "detail-hero spacer-bottom" }, [
        el("div", { className: "detail-hero-top" }, [
          el("div", null, [
            el("button", {
              type: "button",
              className: "btn-sm btn-ghost",
              textContent: "← " + t("back_to_projects"),
              onClick: function() { navigateTo("projects", null); }
            }),
            el("div", { className: "detail-title-row" }, [
              el("span", { className: "project-code", textContent: p.code }),
              el("h2", { className: "detail-title", textContent: p.name }),
              el("span", { className: p.status === "active" ? "badge badge-ok" : "badge", textContent: p.status })
            ]),
            p.description ? el("p", { className: "panel-sub", textContent: p.description }) : null
          ]),
          el("div", { className: "btn-group" }, [
            el("a", { href: exportHref, className: "btn btn-sm", download: "", textContent: t("export_csv") }),
            el("button", {
              type: "button",
              className: "btn-sm",
              textContent: t("view_audit_logs"),
              onClick: async function() {
                state.auditFilters.project_id = p.id;
                state.auditOffset = 0;
                await loadAuditLogs();
                navigateTo("audit", null);
              }
            }),
            el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("add_member"), onClick: function() { openAddMemberDialog(d); } }),
            el("button", { type: "button", className: "btn-sm", textContent: t("edit_project"), onClick: function() { openProjectDialog(p); } }),
            admin
              ? el("button", {
                  type: "button",
                  className: "btn-sm btn-danger",
                  textContent: t("delete"),
                  onClick: async function() {
                    if (!confirm(t("confirm_delete_project"))) return;
                    try {
                      await apiFetch("/admin/api/projects/" + encodeURIComponent(p.id), { method: "DELETE" });
                      state.selectedProjectId = null;
                      state.projectDetail = null;
                      showToast(t("toast_project_deleted"), false);
                      await refreshAll();
                    } catch (err) { showToast(err.message, true); }
                  }
                })
              : null
          ])
        ]),
        el("div", { className: "owner-strip" }, [
          el("div", { className: "owner-left" }, [
            el("span", { className: "avatar avatar-accent", "aria-hidden": "true", textContent: initialsOf(p.manager_name || p.manager_email || "?") }),
            el("div", { className: "owner-meta" }, [
              el("div", { className: "owner-label", textContent: t("project_manager_label") }),
              el("div", { className: "owner-name", textContent: p.manager_name ? p.manager_name + " (" + p.manager_email + ")" : t("unassigned_manager") })
            ])
          ]),
          el("div", { className: "btn-group" }, [
            el("span", { className: "badge", textContent: p.member_count + " " + t("members_count") }),
            el("span", { className: "badge badge-primary", textContent: p.active_member_count + " " + t("active_members_short") })
          ])
        ])
      ]),
      el("div", { className: "kpi-grid spacer-bottom" }, [
        el("div", { className: "kpi-card kpi-card-primary" }, [
          el("div", { className: "kpi-label", textContent: t("kpi_spend_vs_budget") }),
          el("div", { className: "kpi-value", textContent: fmtMoney(p.cost_usd) }),
          p.budget_usd !== null ? renderProgressBarSvg(p.budget_utilization_pct || 0, tone) : null,
          el("div", { className: "kpi-sub" }, [
            p.budget_usd !== null
              ? el("span", { className: "badge badge-" + tone, textContent: Number(p.budget_utilization_pct || 0).toFixed(1) + "% / " + fmtMoney(p.budget_usd, 2) })
              : el("span", { textContent: t("kpi_no_budget") })
          ])
        ]),
        makeKpiCard(t("kpi_cost_per_req"), fmtMoney(p.avg_cost_per_request), [
          el("span", { textContent: p.requests.toLocaleString() + " " + t("col_requests").toLowerCase() })
        ]),
        makeKpiCard(t("kpi_tokens_per_req"), fmtCompact(p.avg_tokens_per_request), [
          el("span", { className: "mono", textContent: fmtCompact(p.prompt_tokens) + " in / " + fmtCompact(p.completion_tokens) + " out" })
        ]),
        makeKpiCard(t("col_success"), p.success_rate.toFixed(1) + "%", [
          el("span", { className: "badge badge-ok", textContent: p.success_requests + " ok" }),
          p.error_requests > 0 ? el("span", { className: "badge badge-bad", textContent: p.error_requests + " err" }) : null
        ]),
        makeKpiCard(t("col_latency"), p.avg_latency_ms.toLocaleString() + " ms", [
          el("span", { className: p.secrets_masked > 0 ? "badge badge-warn" : "badge", textContent: p.secrets_masked + " " + t("kpi_secrets_masked") })
        ])
      ]),
      el("div", { className: "charts-grid spacer-bottom" }, [
        renderDailyTrendCard(d.daily),
        renderModelBreakdownTable(d.models)
      ]),
      el("div", { className: "panel" }, [
        el("div", { className: "panel-header" }, [
          el("div", null, [
            el("h2", { className: "panel-title", textContent: t("member_cost_title") + " (" + d.members.length + ")" }),
            el("p", { className: "panel-sub", textContent: t("member_cost_sub") })
          ]),
          el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("add_member"), onClick: function() { openAddMemberDialog(d); } })
        ]),
        el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("member_cost_title") }, [
          el("table", null, [
            el("thead", null, [
              el("tr", null, [
                el("th", { textContent: t("col_member") }),
                el("th", { className: "num", textContent: t("col_requests") }),
                el("th", { className: "num", textContent: t("col_tokens") }),
                el("th", { className: "num", textContent: t("col_cost") }),
                el("th", { textContent: t("col_share") }),
                el("th", { className: "num", textContent: t("col_cost_req") }),
                el("th", { className: "num", textContent: t("col_latency") }),
                el("th", { className: "num", textContent: t("col_masked") }),
                el("th", { textContent: t("col_actions") })
              ])
            ]),
            membersBody
          ])
        ])
      ])
    ]);
  }

  function renderProjectsTab() {
    if (state.selectedProjectId) {
      return renderProjectDetailView();
    }

    var admin = isAdmin();
    var q = state.projectSearch.trim().toLowerCase();
    var filtered = state.projects.filter(function(p) {
      if (state.projectStatusFilter !== "all" && p.status !== state.projectStatusFilter) return false;
      if (!q) return true;
      return (
        p.code.toLowerCase().indexOf(q) >= 0 ||
        p.name.toLowerCase().indexOf(q) >= 0 ||
        (p.manager_name && p.manager_name.toLowerCase().indexOf(q) >= 0) ||
        (p.manager_email && p.manager_email.toLowerCase().indexOf(q) >= 0)
      );
    });

    var searchIn = el("input", {
      id: "project-search-input",
      type: "search",
      className: "search-input",
      placeholder: t("search_projects"),
      value: state.projectSearch,
      onInput: function(e) { state.projectSearch = e.target.value; renderRoot(); }
    });

    var statusFilters = [
      { id: "all", label: t("filter_all") },
      { id: "active", label: t("filter_active") },
      { id: "archived", label: t("filter_archived") }
    ];

    var gridNode;
    if (filtered.length === 0) {
      gridNode = el("div", { className: "panel" }, [
        el("div", { className: "empty-state" }, [
          el("p", { className: "empty-title", textContent: t("no_projects_title") }),
          el("span", { textContent: admin ? t("no_projects_desc_admin") : t("no_projects_desc_mgr") }),
          admin
            ? el("button", { type: "button", className: "btn-primary", textContent: "+ " + t("create_project"), onClick: function() { openProjectDialog(null); } })
            : null
        ])
      ]);
    } else {
      gridNode = el("div", { className: "project-grid" }, filtered.map(function(p) {
        var tone = budgetTone(p.budget_utilization_pct);
        return el("article", { className: "project-card" }, [
          el("div", { className: "project-card-head" }, [
            el("div", null, [
              el("span", { className: "project-code", textContent: p.code }),
              el("h3", { className: "project-name", textContent: p.name }),
              p.description ? el("p", { className: "project-desc", textContent: p.description }) : null
            ]),
            el("span", { className: p.status === "active" ? "badge badge-ok" : "badge", textContent: p.status })
          ]),
          el("div", { className: "owner-strip" }, [
            el("div", { className: "owner-left" }, [
              el("span", { className: "avatar avatar-accent", "aria-hidden": "true", textContent: initialsOf(p.manager_name || p.manager_email || "?") }),
              el("div", { className: "owner-meta" }, [
                el("div", { className: "owner-label", textContent: t("project_manager_label") }),
                el("div", { className: "owner-name", textContent: p.manager_name || t("unassigned_manager") })
              ])
            ]),
            el("span", { className: "badge", textContent: p.member_count + " " + t("members_count") })
          ]),
          el("div", { className: "budget-block" }, [
            el("div", { className: "budget-row" }, [
              el("span", { className: "budget-spend", textContent: fmtMoney(p.cost_usd) }),
              el("span", {
                className: "budget-cap",
                textContent: p.budget_usd !== null
                  ? "/ " + fmtMoney(p.budget_usd, 2) + " (" + Number(p.budget_utilization_pct || 0).toFixed(1) + "%)"
                  : t("kpi_no_budget")
              })
            ]),
            renderProgressBarSvg(p.budget_utilization_pct !== null ? p.budget_utilization_pct : (p.requests > 0 ? 15 : 0), tone)
          ]),
          el("div", { className: "mini-metrics" }, [
            el("div", { className: "mini-metric" }, [
              el("span", { className: "mini-metric-label", textContent: t("col_cost_req") }),
              el("span", { className: "mini-metric-val", textContent: fmtMoney(p.avg_cost_per_request) })
            ]),
            el("div", { className: "mini-metric" }, [
              el("span", { className: "mini-metric-label", textContent: t("col_requests") }),
              el("span", { className: "mini-metric-val", textContent: p.requests.toLocaleString() })
            ]),
            el("div", { className: "mini-metric" }, [
              el("span", { className: "mini-metric-label", textContent: t("col_success") }),
              el("span", { className: "mini-metric-val", textContent: p.success_rate.toFixed(0) + "%" })
            ]),
            el("div", { className: "mini-metric" }, [
              el("span", { className: "mini-metric-label", textContent: t("col_latency") }),
              el("span", { className: "mini-metric-val", textContent: p.avg_latency_ms > 0 ? p.avg_latency_ms + "ms" : "-" })
            ])
          ]),
          el("div", { className: "project-card-foot" }, [
            el("button", {
              type: "button",
              className: "btn-primary btn-sm",
              textContent: t("inspect_project") + " →",
              onClick: function() { navigateTo("projects", p.id); }
            }),
            admin
              ? el("button", { type: "button", className: "btn-sm", textContent: t("edit"), onClick: function() { openProjectDialog(p); } })
              : null
          ])
        ]);
      }));
    }

    return el("div", null, [
      el("div", { className: "panel spacer-bottom" }, [
        el("div", { className: "panel-header" }, [
          el("div", null, [
            el("h2", { className: "panel-title", textContent: t("projects_title") }),
            el("p", { className: "panel-sub", textContent: t("projects_sub") })
          ]),
          admin
            ? el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("create_project"), onClick: function() { openProjectDialog(null); } })
            : null
        ]),
        el("div", { className: "toolbar-row" }, [
          searchIn,
          el("div", { className: "period-pills", role: "group" }, statusFilters.map(function(sf) {
            return el("button", {
              type: "button",
              className: "period-pill",
              "aria-pressed": state.projectStatusFilter === sf.id ? "true" : "false",
              textContent: sf.label,
              onClick: function() { state.projectStatusFilter = sf.id; renderRoot(); }
            });
          }))
        ])
      ]),
      gridNode
    ]);
  }

  function openUserDialog(existing) {
    var isEdit = Boolean(existing);
    var emailIn = el("input", { type: "email", required: true, value: existing ? existing.email : "", disabled: isEdit });
    var nameIn = el("input", { type: "text", required: true, value: existing ? existing.name : "" });
    var pwIn = el("input", { type: "password", minlength: "8", required: !isEdit });
    var roleSel = el("select", null, [
      el("option", { value: "user", textContent: t("role_user") + " (user)" }),
      el("option", { value: "manager", textContent: t("role_manager") + " (manager)" }),
      el("option", { value: "admin", textContent: t("role_admin") + " (admin)" })
    ]);
    roleSel.value = existing ? existing.role : "user";

    var statusSel = el("select", null, [
      el("option", { value: "active", textContent: "active" }),
      el("option", { value: "disabled", textContent: "disabled" })
    ]);
    statusSel.value = existing ? existing.status : "active";

    var projSel = el("select", null, [
      el("option", { value: "", textContent: "(none)" })
    ].concat(state.projects.map(function(pr) { return el("option", { value: pr.id, textContent: pr.code + " · " + pr.name }); })));
    projSel.value = (existing && existing.default_project_id) || "";

    var teamSel = el("select", null, [
      el("option", { value: "", textContent: "(none)" })
    ].concat(state.teams.map(function(tm) { return el("option", { value: tm.id, textContent: tm.name }); })));
    teamSel.value = (existing && existing.team_id) || "";

    var modelsIn = el("input", { type: "text", placeholder: "qwen4-35b-a3b", value: existing ? existing.allowed_models.join(", ") : "" });
    var budgetIn = el("input", { type: "number", step: "0.01", min: "0", value: existing && existing.max_budget_usd !== null ? existing.max_budget_usd : "" });
    var rpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.rpm_limit !== null ? existing.rpm_limit : "" });
    var tpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.tpm_limit !== null ? existing.tpm_limit : "" });
    var errEl = el("div", { className: "hidden", role: "alert" });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        var payload = {
          name: nameIn.value.trim(),
          role: roleSel.value,
          status: statusSel.value,
          team_id: teamSel.value || null,
          default_project_id: projSel.value || null,
          allowed_models: modelsIn.value.split(",").map(function(s) { return s.trim(); }).filter(Boolean),
          max_budget_usd: budgetIn.value === "" ? null : Number(budgetIn.value),
          rpm_limit: rpmIn.value === "" ? null : Number(rpmIn.value),
          tpm_limit: tpmIn.value === "" ? null : Number(tpmIn.value)
        };
        try {
          if (isEdit) {
            await apiFetch("/admin/api/users/" + encodeURIComponent(existing.id), { method: "PATCH", body: JSON.stringify(payload) });
          } else {
            payload.email = emailIn.value.trim();
            payload.password = pwIn.value;
            await apiFetch("/admin/api/users", { method: "POST", body: JSON.stringify(payload) });
          }
          document.getElementById("admin-dialog").close();
          showToast(t("toast_saved"), false);
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("email") }), emailIn]),
        el("div", { className: "field" }, [el("label", { textContent: t("col_name") }), nameIn])
      ]),
      !isEdit ? el("div", { className: "field" }, [el("label", { textContent: t("password") + " (min 8)" }), pwIn]) : null,
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("col_role") }), roleSel]),
        el("div", { className: "field" }, [el("label", { textContent: t("col_status") }), statusSel])
      ]),
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("col_default_project") }), projSel]),
        el("div", { className: "field" }, [el("label", { textContent: t("col_team") }), teamSel])
      ]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_models") }), modelsIn]),
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("col_budget") }), budgetIn]),
        el("div", { className: "field" }, [el("label", { textContent: "RPM" }), rpmIn])
      ]),
      el("div", { className: "field" }, [el("label", { textContent: "TPM" }), tpmIn]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);

    openDialog(isEdit ? t("edit") + ": " + existing.email : t("create_user"), form);
  }

  function openResetPwDialog(user) {
    var pwIn = el("input", { type: "password", minlength: "8", required: true });
    var errEl = el("div", { className: "hidden", role: "alert" });
    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        try {
          await apiFetch("/admin/api/users/" + encodeURIComponent(user.id) + "/reset-password", {
            method: "POST",
            body: JSON.stringify({ password: pwIn.value })
          });
          document.getElementById("admin-dialog").close();
          showToast(t("toast_pw_updated") + user.email, false);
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

  function openTeamDialog(existing) {
    var isEdit = Boolean(existing);
    var nameIn = el("input", { type: "text", required: true, value: existing ? existing.name : "" });
    var modelsIn = el("input", { type: "text", placeholder: "qwen4-35b-a3b", value: existing ? existing.allowed_models.join(", ") : "" });
    var budgetIn = el("input", { type: "number", step: "0.01", min: "0", value: existing && existing.max_budget_usd !== null ? existing.max_budget_usd : "" });
    var rpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.rpm_limit !== null ? existing.rpm_limit : "" });
    var tpmIn = el("input", { type: "number", step: "1", min: "0", value: existing && existing.tpm_limit !== null ? existing.tpm_limit : "" });
    var errEl = el("div", { className: "hidden", role: "alert" });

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
          showToast(t("toast_saved"), false);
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
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("col_budget") }), budgetIn]),
        el("div", { className: "field" }, [el("label", { textContent: "RPM" }), rpmIn])
      ]),
      el("div", { className: "field" }, [el("label", { textContent: "TPM" }), tpmIn]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);
    openDialog(isEdit ? t("edit") + ": " + existing.name : t("create_team"), form);
  }

  function renderUsersTab() {
    var subTabs = el("div", { className: "sub-tabs", role: "tablist" }, [
      el("button", {
        type: "button",
        role: "tab",
        className: "sub-tab",
        "aria-selected": state.usersSubTab === "users" ? "true" : "false",
        textContent: t("col_user") + " (" + state.users.length + ")",
        onClick: function() { state.usersSubTab = "users"; renderRoot(); }
      }),
      el("button", {
        type: "button",
        role: "tab",
        className: "sub-tab",
        "aria-selected": state.usersSubTab === "teams" ? "true" : "false",
        textContent: t("tab_teams") + " (" + state.teams.length + ")",
        onClick: function() { state.usersSubTab = "teams"; renderRoot(); }
      })
    ]);

    if (state.usersSubTab === "teams") {
      var teamBody = el("tbody", null, state.teams.length === 0
        ? [el("tr", null, [el("td", { colspan: "5", className: "muted", textContent: t("no_data") })])]
        : state.teams.map(function(tm) {
            return el("tr", null, [
              el("td", { textContent: tm.name }),
              el("td", { className: "mono", textContent: tm.allowed_models.length ? tm.allowed_models.join(", ") : "*" }),
              el("td", { className: "num mono", textContent: tm.max_budget_usd !== null ? "$" + tm.max_budget_usd : "-" }),
              el("td", { className: "num mono", textContent: (tm.rpm_limit ?? "-") + " / " + (tm.tpm_limit ?? "-") }),
              el("td", null, [el("button", { type: "button", className: "btn-sm", textContent: t("edit"), onClick: function() { openTeamDialog(tm); } })])
            ]);
          })
      );
      return el("div", { className: "panel" }, [
        el("div", { className: "panel-header" }, [
          subTabs,
          el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("create_team"), onClick: function() { openTeamDialog(null); } })
        ]),
        el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_teams") }, [
          el("table", null, [
            el("thead", null, [
              el("tr", null, [
                el("th", { textContent: t("col_name") }),
                el("th", { textContent: t("col_models") }),
                el("th", { className: "num", textContent: t("col_budget") }),
                el("th", { className: "num", textContent: t("col_limits") }),
                el("th", { textContent: t("col_actions") })
              ])
            ]),
            teamBody
          ])
        ])
      ]);
    }

    var uq = state.userSearch.trim().toLowerCase();
    var filteredUsers = state.users.filter(function(u) {
      if (!uq) return true;
      return u.email.toLowerCase().indexOf(uq) >= 0 || u.name.toLowerCase().indexOf(uq) >= 0;
    });

    var tbody = el("tbody", null, filteredUsers.length === 0
      ? [el("tr", null, [el("td", { colspan: "7", className: "muted", textContent: t("no_data") })])]
      : filteredUsers.map(function(u) {
          var badgeClass = u.status === "active" ? "badge badge-ok" : "badge badge-bad";
          var roleBadgeClass = u.role === "admin" ? "badge badge-primary" : (u.role === "manager" ? "badge badge-accent" : "badge");
          return el("tr", null, [
            el("td", null, [
              el("div", { className: "member-cell" }, [
                el("span", { className: u.role === "manager" ? "avatar avatar-accent" : "avatar", "aria-hidden": "true", textContent: initialsOf(u.name || u.email) }),
                el("div", null, [
                  el("div", { className: "member-name-row", textContent: u.name }),
                  el("div", { className: "member-email mono", textContent: u.email })
                ])
              ])
            ]),
            el("td", null, [
              el("div", { className: "btn-group" }, [
                el("span", { className: roleBadgeClass, textContent: u.role }),
                u.managed_project_count > 0 ? el("span", { className: "badge", textContent: "PM×" + u.managed_project_count }) : null
              ])
            ]),
            el("td", null, [el("span", { className: badgeClass, textContent: u.status })]),
            el("td", { textContent: u.default_project_name || "-" }),
            el("td", { textContent: u.team_name || "-" }),
            el("td", { className: "mono", textContent: (u.max_budget_usd !== null ? "$" + u.max_budget_usd : "-") + " · " + (u.rpm_limit ?? "-") + "/" + (u.tpm_limit ?? "-") }),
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
                    } catch (err) { showToast(err.message, true); }
                  }
                })
              ])
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        subTabs,
        el("div", { className: "btn-group" }, [
          el("input", {
            id: "user-search-input",
            type: "search",
            className: "search-input",
            placeholder: t("search_users"),
            value: state.userSearch,
            onInput: function(e) { state.userSearch = e.target.value; renderRoot(); }
          }),
          el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("create_user"), onClick: function() { openUserDialog(null); } })
        ])
      ]),
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_users") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_user") }),
              el("th", { textContent: t("col_role") }),
              el("th", { textContent: t("col_status") }),
              el("th", { textContent: t("col_default_project") }),
              el("th", { textContent: t("col_team") }),
              el("th", { textContent: t("col_budget") + " · " + t("col_limits") }),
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
            el("td", { textContent: fmtDate(s.expires_at) }),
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
                      } catch (err) { showToast(err.message, true); }
                    }
                  })
                : el("span", { className: "muted", textContent: "-" })
            ])
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { className: "panel-title", textContent: t("tab_sessions") }),
        el("div", { className: "period-pills", role: "group" }, [
          el("button", {
            type: "button",
            className: "period-pill",
            "aria-pressed": state.sessionsActiveOnly ? "true" : "false",
            textContent: t("active_only"),
            onClick: async function() { state.sessionsActiveOnly = true; await loadSessions(); renderRoot(); }
          }),
          el("button", {
            type: "button",
            className: "period-pill",
            "aria-pressed": !state.sessionsActiveOnly ? "true" : "false",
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

  function openPricingDialog(modelName, existingRate) {
    var modelIn = el("input", { type: "text", required: true, placeholder: "qwen4-35b-a3b", value: modelName || "", disabled: Boolean(modelName) });
    var inCost = el("input", { type: "number", step: "0.0001", min: "0", required: true, placeholder: "0.35", value: existingRate ? existingRate.input_cost_per_1m : "" });
    var outCost = el("input", { type: "number", step: "0.0001", min: "0", required: true, placeholder: "1.40", value: existingRate ? existingRate.output_cost_per_1m : "" });
    var errEl = el("div", { className: "hidden", role: "alert" });

    var form = el("form", {
      onSubmit: async function(e) {
        e.preventDefault();
        errEl.className = "hidden";
        try {
          await apiFetch("/admin/api/model-pricing", {
            method: "PUT",
            body: JSON.stringify({
              model_name: modelIn.value.trim(),
              input_cost_per_1m: Number(inCost.value),
              output_cost_per_1m: Number(outCost.value)
            })
          });
          document.getElementById("admin-dialog").close();
          showToast(t("toast_pricing_saved"), false);
          await refreshAll();
        } catch (err) {
          errEl.className = "alert alert-error";
          errEl.textContent = err.message;
        }
      }
    }, [
      errEl,
      el("div", { className: "field" }, [el("label", { textContent: t("col_model_name") }), modelIn]),
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("input_price_1m") }), inCost]),
        el("div", { className: "field" }, [el("label", { textContent: t("output_price_1m") }), outCost])
      ]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);

    openDialog(t("set_price") + (modelName ? ": " + modelName : ""), form);
  }

  function openAddModelDialog() {
    var nameIn = el("input", { type: "text", required: true, placeholder: "qwen4-35b-a3b" });
    var targetIn = el("input", { type: "text", required: true, placeholder: "openai/qwen4-35b-a3b" });
    var apiBaseIn = el("input", { type: "url", required: true, placeholder: "http://192.168.82.50:11434/v1" });
    var apiKeyIn = el("input", { type: "password", placeholder: "API key (encrypted in LiteLLM DB)" });
    var rpmIn = el("input", { type: "number", min: "1" });
    var tpmIn = el("input", { type: "number", min: "1" });
    var inPrice = el("input", { type: "number", step: "0.0001", min: "0", placeholder: "0.35" });
    var outPrice = el("input", { type: "number", step: "0.0001", min: "0", placeholder: "1.40" });
    var errEl = el("div", { className: "hidden", role: "alert" });
    var discoveredSel = el("select", { className: "hidden stack-row-grow" });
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
          list.forEach(function(id) { discoveredSel.appendChild(el("option", { value: id, textContent: id })); });
          discoveredSel.className = "stack-row-grow";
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
              tpm: tpmIn.value ? Number(tpmIn.value) : null,
              input_cost_per_1m: inPrice.value !== "" ? Number(inPrice.value) : null,
              output_cost_per_1m: outPrice.value !== "" ? Number(outPrice.value) : null
            })
          });
          document.getElementById("admin-dialog").close();
          showToast(t("toast_saved"), false);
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
      el("div", { className: "field stack-row" }, [discoverBtn, discoveredSel]),
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("col_model_name") }), nameIn]),
        el("div", { className: "field" }, [el("label", { textContent: t("col_upstream") }), targetIn])
      ]),
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: "RPM" }), rpmIn]),
        el("div", { className: "field" }, [el("label", { textContent: "TPM" }), tpmIn])
      ]),
      el("div", { className: "field-grid-2" }, [
        el("div", { className: "field" }, [el("label", { textContent: t("input_price_1m") }), inPrice]),
        el("div", { className: "field" }, [el("label", { textContent: t("output_price_1m") }), outPrice])
      ]),
      el("button", { type: "submit", className: "btn-primary", textContent: t("save") })
    ]);
    openDialog(t("add_model"), form);
  }

  function renderModelsTab() {
    var poolCounts = {};
    state.models.forEach(function(m) { poolCounts[m.model_name] = (poolCounts[m.model_name] || 0) + 1; });
    var pricingMap = {};
    state.pricing.forEach(function(pr) { pricingMap[pr.model_name] = pr; });

    var tbody = el("tbody", null, state.models.length === 0
      ? [el("tr", null, [el("td", { colspan: "6", className: "muted", textContent: t("no_data") })])]
      : state.models.map(function(m) {
          var count = poolCounts[m.model_name] || 1;
          var pr = pricingMap[m.model_name] || null;
          var nameCell = el("td", { className: "mono" }, [
            document.createTextNode(m.model_name + " "),
            count > 1 ? el("span", { className: "badge badge-primary", textContent: count + "x" }) : null
          ]);
          var priceCell = pr
            ? el("td", { className: "mono", textContent: "$" + pr.input_cost_per_1m + " / $" + pr.output_cost_per_1m })
            : el("td", null, [el("span", { className: "badge", textContent: t("price_not_set") })]);
          return el("tr", null, [
            nameCell,
            el("td", { className: "mono", textContent: m.litellm_model }),
            el("td", { className: "mono", textContent: m.api_base || "-" }),
            el("td", { className: "mono", textContent: (m.rpm ?? "-") + " / " + (m.tpm ?? "-") }),
            priceCell,
            el("td", null, [
              el("div", { className: "btn-group" }, [
                el("button", { type: "button", className: "btn-sm", textContent: t("set_price"), onClick: function() { openPricingDialog(m.model_name, pr); } }),
                el("button", {
                  type: "button",
                  className: "btn-sm btn-danger",
                  textContent: t("delete"),
                  onClick: async function() {
                    if (!confirm(t("confirm_delete_model"))) return;
                    try {
                      await apiFetch("/admin/api/models/" + encodeURIComponent(m.id), { method: "DELETE" });
                      await refreshAll();
                    } catch (err) { showToast(err.message, true); }
                  }
                })
              ])
            ])
          ]);
        })
    );

    var pricingBody = el("tbody", null, state.pricing.length === 0
      ? [el("tr", null, [el("td", { colspan: "4", className: "muted", textContent: t("no_data") })])]
      : state.pricing.map(function(pr) {
          return el("tr", null, [
            el("td", { className: "mono", textContent: pr.model_name }),
            el("td", { className: "num mono", textContent: "$" + Number(pr.input_cost_per_1m).toFixed(4) }),
            el("td", { className: "num mono", textContent: "$" + Number(pr.output_cost_per_1m).toFixed(4) }),
            el("td", null, [
              el("div", { className: "btn-group" }, [
                el("button", { type: "button", className: "btn-sm", textContent: t("edit"), onClick: function() { openPricingDialog(pr.model_name, pr); } }),
                el("button", {
                  type: "button",
                  className: "btn-sm btn-danger",
                  textContent: t("delete"),
                  onClick: async function() {
                    if (!confirm(t("confirm_delete_pricing"))) return;
                    try {
                      await apiFetch("/admin/api/model-pricing/" + encodeURIComponent(pr.model_name), { method: "DELETE" });
                      await refreshAll();
                    } catch (err) { showToast(err.message, true); }
                  }
                })
              ])
            ])
          ]);
        })
    );

    return el("div", null, [
      el("div", { className: "panel spacer-bottom" }, [
        el("div", { className: "panel-header" }, [
          el("div", null, [
            el("h2", { className: "panel-title", textContent: t("tab_models") }),
            el("p", { className: "panel-sub", textContent: t("pool_banner") })
          ]),
          el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("add_model"), onClick: openAddModelDialog })
        ]),
        el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_models") }, [
          el("table", null, [
            el("thead", null, [
              el("tr", null, [
                el("th", { textContent: t("col_model_name") }),
                el("th", { textContent: t("col_upstream") }),
                el("th", { textContent: t("col_api_base") }),
                el("th", { textContent: t("col_limits") }),
                el("th", { textContent: t("col_pricing") }),
                el("th", { textContent: t("col_actions") })
              ])
            ]),
            tbody
          ])
        ])
      ]),
      el("div", { className: "panel" }, [
        el("div", { className: "panel-header" }, [
          el("div", null, [
            el("h2", { className: "panel-title", textContent: t("pricing_section_title") }),
            el("p", { className: "panel-sub", textContent: t("pricing_section_sub") })
          ]),
          el("button", { type: "button", className: "btn-primary btn-sm", textContent: "+ " + t("add_pricing"), onClick: function() { openPricingDialog("", null); } })
        ]),
        el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("pricing_section_title") }, [
          el("table", null, [
            el("thead", null, [
              el("tr", null, [
                el("th", { textContent: t("col_model_name") }),
                el("th", { className: "num", textContent: t("input_price_1m") }),
                el("th", { className: "num", textContent: t("output_price_1m") }),
                el("th", { textContent: t("col_actions") })
              ])
            ]),
            pricingBody
          ])
        ])
      ])
    ]);
  }

  function openAuditInspectDialog(log) {
    var content = el("div", null, [
      el("div", { className: "muted mono spacer-bottom", textContent: "Trace: " + log.trace_id + " | Model: " + log.model + " | User: " + (log.user_email || log.user_id) }),
      log.langfuse_url
        ? el("div", { className: "spacer-bottom" }, [el("a", { href: log.langfuse_url, target: "_blank", rel: "noopener noreferrer", className: "btn btn-sm", textContent: t("langfuse") })])
        : null,
      log.secrets_masked_rules && log.secrets_masked_rules.length > 0
        ? el("div", { className: "btn-group spacer-bottom" }, log.secrets_masked_rules.map(function(r) {
            return el("span", { className: "badge badge-warn", textContent: r });
          }))
        : null,
      log.error_message ? el("div", { className: "alert alert-error", textContent: log.error_message }) : null,
      el("strong", { textContent: "input_json" }),
      el("pre", { className: "json-view", textContent: JSON.stringify(log.input_json, null, 2) }),
      el("div", { className: "spacer-top" }, [el("strong", { textContent: "output_json" })]),
      el("pre", { className: "json-view", textContent: log.output_json ? JSON.stringify(log.output_json, null, 2) : "null" })
    ]);
    openDialog(t("inspect"), content);
  }

  function renderAuditTab() {
    var f = state.auditFilters;
    var projectById = {};
    state.projects.forEach(function(p) { projectById[p.id] = p; });

    var projSel = el("select", null, [
      el("option", { value: "", textContent: t("all") })
    ].concat(state.projects.map(function(p) { return el("option", { value: p.id, textContent: p.code + " · " + p.name }); })));
    projSel.value = f.project_id || "";

    var userIn = el("input", { type: "text", placeholder: "user_id", value: f.user_id });
    var modelIn = el("input", { type: "text", placeholder: "qwen4-35b-a3b", value: f.model });
    var statusSel = el("select", null, [
      el("option", { value: "", textContent: t("all") }),
      el("option", { value: "success", textContent: "success" }),
      el("option", { value: "error", textContent: "error" }),
      el("option", { value: "blocked", textContent: "blocked" })
    ]);
    statusSel.value = f.status || "";
    var qIn = el("input", { type: "search", placeholder: "search...", value: f.q });

    var filterForm = el("form", {
      className: "filters-bar",
      onSubmit: async function(e) {
        e.preventDefault();
        state.auditFilters = {
          project_id: projSel.value,
          user_id: userIn.value.trim(),
          model: modelIn.value.trim(),
          status: statusSel.value,
          q: qIn.value.trim()
        };
        state.auditOffset = 0;
        await loadAuditLogs();
        renderRoot();
      }
    }, [
      el("div", { className: "field" }, [el("label", { textContent: t("col_project") }), projSel]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_user") }), userIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_model_name") }), modelIn]),
      el("div", { className: "field" }, [el("label", { textContent: t("col_status") }), statusSel]),
      el("div", { className: "field" }, [el("label", { textContent: "q" }), qIn]),
      el("button", { type: "submit", className: "btn-primary btn-sm", textContent: t("apply") }),
      el("button", {
        type: "button",
        className: "btn-sm",
        textContent: t("reset"),
        onClick: async function() {
          state.auditFilters = { project_id: "", user_id: "", model: "", status: "", q: "" };
          state.auditOffset = 0;
          await loadAuditLogs();
          renderRoot();
        }
      })
    ]);

    var tbody = el("tbody", null, state.auditLogs.length === 0
      ? [el("tr", null, [el("td", { colspan: "9", className: "muted", textContent: t("no_data") })])]
      : state.auditLogs.map(function(log) {
          var badgeClass = log.status === "success" || log.status === "ok" ? "badge badge-ok" : "badge badge-bad";
          var maskClass = log.secrets_masked_count > 0 ? "badge badge-warn" : "badge";
          var proj = log.project_id ? projectById[log.project_id] : null;
          return el("tr", null, [
            el("td", { textContent: fmtDate(log.created_at) }),
            el("td", { className: "mono", textContent: log.user_email || log.user_id }),
            el("td", null, [proj ? el("span", { className: "project-code", textContent: proj.code }) : el("span", { className: "muted", textContent: "-" })]),
            el("td", { className: "mono", textContent: log.model }),
            el("td", null, [el("span", { className: badgeClass, textContent: log.status })]),
            el("td", { className: "num mono", textContent: fmtCompact(log.prompt_tokens) + " / " + fmtCompact(log.completion_tokens) }),
            el("td", { className: "num mono", textContent: fmtMoney(log.cost_usd) + " · " + log.latency_ms + "ms" }),
            el("td", null, [el("span", { className: maskClass, textContent: String(log.secrets_masked_count) })]),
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
        el("h2", { className: "panel-title", textContent: t("tab_audit") })
      ]),
      filterForm,
      el("div", { className: "table-wrapper", tabindex: "0", role: "region", "aria-label": t("tab_audit") }, [
        el("table", null, [
          el("thead", null, [
            el("tr", null, [
              el("th", { textContent: t("col_time") }),
              el("th", { textContent: t("col_user") }),
              el("th", { textContent: t("col_project") }),
              el("th", { textContent: t("col_model_name") }),
              el("th", { textContent: t("col_status") }),
              el("th", { className: "num", textContent: t("col_tokens") }),
              el("th", { className: "num", textContent: t("col_cost") + " · " + t("col_latency") }),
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
            disabled: state.auditOffset <= 0,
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
            disabled: state.auditOffset + state.auditLimit >= state.auditTotal,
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
            el("td", { textContent: fmtDate(ev.created_at) }),
            el("td", { className: "mono", textContent: ev.actor_email || ev.actor_user_id || "system" }),
            el("td", null, [el("span", { className: "badge", textContent: ev.action })]),
            el("td", { className: "mono", textContent: (ev.target_type || "-") + ":" + (ev.target_id || "-") }),
            el("td", { className: "mono", textContent: JSON.stringify(ev.details_json) })
          ]);
        })
    );

    return el("div", { className: "panel" }, [
      el("div", { className: "panel-header" }, [
        el("h2", { className: "panel-title", textContent: t("tab_events") })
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
    var admin = isAdmin();
    var allowedTabs = admin ? ["overview", "projects", "users", "sessions", "models", "audit", "events"] : ["overview", "projects", "audit"];
    if (allowedTabs.indexOf(state.activeTab) < 0) state.activeTab = "overview";

    var body = null;
    if (state.activeTab === "overview") body = renderOverviewTab();
    else if (state.activeTab === "projects") body = renderProjectsTab();
    else if (state.activeTab === "users") body = renderUsersTab();
    else if (state.activeTab === "sessions") body = renderSessionsTab();
    else if (state.activeTab === "models") body = renderModelsTab();
    else if (state.activeTab === "audit") body = renderAuditTab();
    else body = renderEventsTab();

    var alertNode = el("div", { id: "admin-alert", className: "hidden", role: "status" });

    var shell = el("div", { className: "console-shell" }, [
      renderSidebarNode(false),
      el("div", { className: "console-content" }, [
        renderHeaderBar(),
        el("main", { className: "console-main" }, [alertNode, body])
      ])
    ]);

    if (state.toast) {
      alertNode.className = state.toast.isError ? "alert alert-error" : "alert alert-success";
      alertNode.replaceChildren(
        el("span", { textContent: state.toast.msg }),
        el("button", { type: "button", className: "btn-sm btn-ghost", textContent: t("close"), onClick: function() { showToast(""); } })
      );
    }

    return shell;
  }

  function renderRoot() {
    var app = document.getElementById("admin-app");
    if (!app) return;
    var active = document.activeElement;
    var activeId = active && active.id ? active.id : "";
    var selStart = activeId && typeof active.selectionStart === "number" ? active.selectionStart : null;
    var selEnd = activeId && typeof active.selectionEnd === "number" ? active.selectionEnd : null;
    if (!state.user) {
      app.replaceChildren(renderLoginView());
    } else {
      app.replaceChildren(renderDashboard());
    }
    if (activeId) {
      var restored = document.getElementById(activeId);
      if (restored && typeof restored.focus === "function") {
        restored.focus();
        if (selStart !== null && typeof restored.setSelectionRange === "function") {
          try { restored.setSelectionRange(selStart, selEnd); } catch (e) {}
        }
      }
    }
  }

  async function loadSessions() {
    var res = await apiFetch("/admin/api/sessions?active=" + (state.sessionsActiveOnly ? "true" : "false"));
    state.sessions = res.sessions || [];
  }

  async function loadProjectDetail(projectId) {
    try {
      state.projectDetail = await apiFetch("/admin/api/projects/" + encodeURIComponent(projectId) + "/analytics?days=" + encodeURIComponent(String(state.days)));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function loadAuditLogs() {
    var p = new URLSearchParams();
    p.set("limit", String(state.auditLimit));
    p.set("offset", String(state.auditOffset));
    if (state.auditFilters.project_id) p.set("project_id", state.auditFilters.project_id);
    if (state.auditFilters.user_id) p.set("user_id", state.auditFilters.user_id);
    if (state.auditFilters.model) p.set("model", state.auditFilters.model);
    if (state.auditFilters.status) p.set("status", state.auditFilters.status);
    if (state.auditFilters.q) p.set("q", state.auditFilters.q);
    var res = await apiFetch("/admin/api/audit-logs?" + p.toString());
    state.auditLogs = res.logs || [];
    state.auditTotal = res.total || 0;
  }

  async function refreshAnalytics() {
    if (!state.user) return;
    var tasks = [
      apiFetch("/admin/api/analytics/overview?days=" + encodeURIComponent(String(state.days))),
      apiFetch("/admin/api/projects?days=" + encodeURIComponent(String(state.days)))
    ];
    if (state.selectedProjectId) {
      tasks.push(loadProjectDetail(state.selectedProjectId));
    }
    var res = await Promise.allSettled(tasks);
    if (res[0].status === "fulfilled") state.overview = res[0].value;
    if (res[1].status === "fulfilled") state.projects = res[1].value.projects || [];
  }

  async function refreshAll() {
    if (!state.user) return;
    var admin = isAdmin();
    var baseTasks = [
      apiFetch("/healthz"),
      apiFetch("/admin/api/analytics/overview?days=" + encodeURIComponent(String(state.days))),
      apiFetch("/admin/api/projects?days=" + encodeURIComponent(String(state.days))),
      apiFetch("/admin/api/directory"),
      loadAuditLogs()
    ];
    if (state.selectedProjectId) {
      baseTasks.push(loadProjectDetail(state.selectedProjectId));
    }
    var baseResults = await Promise.allSettled(baseTasks);
    if (baseResults[0].status === "fulfilled") state.health = baseResults[0].value;
    if (baseResults[1].status === "fulfilled") state.overview = baseResults[1].value;
    if (baseResults[2].status === "fulfilled") state.projects = baseResults[2].value.projects || [];
    if (baseResults[3].status === "fulfilled") state.directory = baseResults[3].value.users || [];

    if (admin) {
      var adminResults = await Promise.allSettled([
        apiFetch("/admin/api/stats"),
        apiFetch("/admin/api/users"),
        apiFetch("/admin/api/teams"),
        loadSessions(),
        apiFetch("/admin/api/models"),
        apiFetch("/admin/api/model-pricing"),
        apiFetch("/admin/api/admin-events?limit=50&offset=0")
      ]);
      if (adminResults[0].status === "fulfilled") state.stats = adminResults[0].value;
      if (adminResults[1].status === "fulfilled") state.users = adminResults[1].value.users || [];
      if (adminResults[2].status === "fulfilled") state.teams = adminResults[2].value.teams || [];
      if (adminResults[4].status === "fulfilled") state.models = adminResults[4].value.models || [];
      if (adminResults[5].status === "fulfilled") state.pricing = adminResults[5].value.pricing || [];
      if (adminResults[6].status === "fulfilled") {
        state.events = adminResults[6].value.events || [];
        state.eventsTotal = adminResults[6].value.total || 0;
      }
    }

    renderRoot();
  }

  async function boot() {
    renderRoot();
    try {
      var me = await apiFetch("/admin/api/me");
      state.user = me.user;
      state.csrfToken = me.csrfToken;
      state.langfuseUrl = me.langfuse_url || null;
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
  <style nonce="${escapeHtml(opts.cspNonce)}">${BASE_CSS}\n${ADMIN_CSS}</style>
</head>
<body>
  <div id="admin-app"></div>
  <dialog id="admin-dialog" closedby="any" aria-labelledby="dialog-title"></dialog>
  <dialog id="nav-drawer" class="drawer-dialog" closedby="any" aria-label="Navigation"></dialog>
  <script nonce="${escapeHtml(opts.cspNonce)}">${adminScript}</script>
</body>
</html>`;
}
