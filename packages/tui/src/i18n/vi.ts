import type { TuiMessageKey } from "./index"

export const TUI_VI: Record<TuiMessageKey, string> = {
  // Brand
  "tui.brand": "CodeVista",

  // Prompt placeholder & hints
  "tui.prompt.placeholder": "Hỏi CodeVista bất cứ điều gì...",
  "tui.prompt.placeholderOffline": "Hỏi CodeVista (chế độ chỉ cục bộ)...",
  "tui.prompt.hint.send": "Enter để gửi",
  "tui.prompt.hint.newline": "Shift+Enter để xuống dòng",
  "tui.prompt.hint.commands": "Ctrl+P để mở lệnh",
  "tui.prompt.hint.interrupt": "Esc để dừng",
  "tui.prompt.hint.attach": "@ để đính kèm tệp",

  // Header, footer & status bar
  "tui.header.newSession": "Phiên mới",
  "tui.footer.ready": "Sẵn sàng",
  "tui.footer.thinking": "Đang suy nghĩ...",
  "tui.footer.streaming": "Đang phản hồi...",
  "tui.footer.reconnecting": "Đang kết nối lại tới máy chủ...",
  "tui.footer.offline": "Ngoại tuyến · Chỉ cục bộ",
  "tui.status.title": "Trạng thái",
  "tui.status.connected": "Đã kết nối",
  "tui.status.disconnected": "Đã ngắt kết nối",
  "tui.status.model": "Mô hình: {{model}}",
  "tui.status.agent": "Agent: {{agent}}",
  "tui.status.tokens": "{{count}} token",

  // Command palette
  "tui.palette.title": "Bảng lệnh",
  "tui.palette.placeholder": "Tìm lệnh, phiên hoặc cài đặt...",
  "tui.palette.empty": "Không tìm thấy lệnh phù hợp",
  "tui.palette.category.session": "Phiên",
  "tui.palette.category.settings": "Cài đặt",
  "tui.palette.category.archivedSession": "Phiên đã lưu trữ",

  // Session list, delete & rename
  "tui.session.list.title": "Danh sách phiên",
  "tui.session.list.placeholder": "Tìm phiên...",
  "tui.session.list.empty": "Không tìm thấy phiên nào",
  "tui.session.list.allProjects": "Tất cả dự án",
  "tui.session.list.currentProject": "Dự án hiện tại",
  "tui.session.delete.confirm": "Nhấn xóa lần nữa để xóa '{{title}}'",
  "tui.session.delete.success": "Đã xóa phiên",
  "tui.session.rename.title": "Đổi tên phiên",
  "tui.session.rename.placeholder": "Nhập tiêu đề phiên mới...",
  "tui.session.rename.success": "Đã đổi tên phiên",

  // Model picker & local-provider empty-state
  "tui.model.title": "Chọn mô hình",
  "tui.model.placeholder": "Tìm mô hình...",
  "tui.model.empty.title": "Không có mô hình nào khả dụng",
  "tui.model.empty.hint": "Hãy cấu hình nhà cung cấp cục bộ trong codevista.json với baseURL (ví dụ: Ollama tại http://localhost:11434/v1, vLLM tại http://localhost:8000/v1, hoặc LM Studio tại http://localhost:1234/v1).",
  "tui.model.favorite": "Yêu thích",
  "tui.model.recent": "Gần đây",
  "tui.model.connectProvider": "Kết nối nhà cung cấp",

  // Provider / auth dialog
  "tui.provider.title": "Nhà cung cấp",
  "tui.provider.placeholder": "Tìm nhà cung cấp...",
  "tui.provider.apiKey.label": "API key",
  "tui.provider.baseUrl.label": "baseURL",
  "tui.provider.connect": "Kết nối",
  "tui.provider.disconnect": "Ngắt kết nối",
  "tui.provider.connected": "Đã kết nối nhà cung cấp '{{provider}}'",
  "tui.provider.disconnected": "Đã ngắt kết nối nhà cung cấp '{{provider}}'",

  // Theme & language picker
  "tui.theme.title": "Giao diện",
  "tui.theme.placeholder": "Tìm giao diện...",
  "tui.theme.applied": "Đã áp dụng giao diện {{theme}}",
  "tui.language.title": "Ngôn ngữ",
  "tui.language.placeholder": "Chọn ngôn ngữ hiển thị...",
  "tui.language.en": "English",
  "tui.language.vi": "Tiếng Việt",
  "tui.language.applied": "Đã đổi ngôn ngữ sang {{language}}",

  // Permissions & approval prompt
  "tui.permission.title": "Yêu cầu cấp quyền",
  "tui.permission.description": "Cho phép {{tool}} thực hiện {{action}}?",
  "tui.permission.allowOnce": "Cho phép một lần",
  "tui.permission.allowAlways": "Luôn cho phép",
  "tui.permission.deny": "Từ chối",

  // Help modal
  "tui.help.title": "Phím tắt & trợ giúp",
  "tui.help.close": "Nhấn Esc để đóng",
  "tui.help.section.navigation": "Điều hướng",
  "tui.help.section.session": "Phiên",
  "tui.help.section.prompt": "Nhập lệnh",

  // MCP status
  "tui.mcp.title": "Máy chủ MCP",
  "tui.mcp.empty": "Chưa cấu hình máy chủ MCP nào",
  "tui.mcp.count": "{{count}} máy chủ MCP",
  "tui.mcp.status.connecting": "Đang kết nối...",
  "tui.mcp.status.connected": "Đã kết nối",
  "tui.mcp.status.failed": "Thất bại",
  "tui.mcp.status.needsAuth": "Cần đăng nhập",
  "tui.mcp.status.disabled": "Đã tắt",
  "tui.mcp.action.connect": "Kết nối",
  "tui.mcp.action.disconnect": "Ngắt kết nối",
  "tui.mcp.action.retry": "Thử lại",

  // Clipboard & toast notifications
  "tui.toast.copied": "Đã sao chép vào bộ nhớ tạm",
  "tui.toast.copyFailed": "Không thể sao chép vào bộ nhớ tạm",
  "tui.toast.saved": "Đã lưu",
  "tui.toast.reloaded": "Đã tải lại cấu hình",

  // Error banners
  "tui.error.banner.title": "Đã xảy ra lỗi",
  "tui.error.banner.serverUnavailable": "Máy chủ CodeVista không khả dụng. Đang thử lại...",
  "tui.error.banner.egressBlocked": "Yêu cầu ra ngoài tới {{host}} đã bị chặn bởi chính sách chỉ cục bộ.",
  "tui.error.banner.details": "Lỗi: {{message}}",

  // Workflow & bundled skills
  "tui.workflow.skills.title": "Kỹ năng tích hợp",
  "tui.workflow.skills.profile": "Hồ sơ: {{profile}}",
  "tui.workflow.skills.mode.auto": "Tự động kích hoạt",
  "tui.workflow.skills.mode.manual": "Chỉ gọi thủ công",
  "tui.workflow.skills.mode.off": "Đã tắt",
  "tui.workflow.gate.pass": "Đạt cổng kiểm tra",
  "tui.workflow.gate.fail": "Bị chặn bởi cổng kiểm tra",
  "tui.workflow.gate.invalid": "Báo cáo cổng kiểm tra không hợp lệ",
  "tui.workflow.status.label": "Quy trình: {{profile}} ({{mode}})",
}
