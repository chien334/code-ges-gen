import { Agent } from "@codevista/schema/agent"
import type { CreateInput } from "@codevista/schema/automation"

export type MaintenanceLocale = "en" | "vi"

export type MaintenancePresetID =
  | "weekly-security-audit"
  | "weekly-code-hygiene"
  | "weekly-test-coverage"
  | "monthly-deprecation-check"

export interface MaintenancePreset {
  readonly id: MaintenancePresetID
  readonly title: { readonly en: string; readonly vi: string }
  readonly description: { readonly en: string; readonly vi: string }
  readonly cron: string
  readonly subagent: "security-auditor" | "code-reviewer" | "test-engineer"
  readonly skills: readonly string[]
  readonly readOnly: true
  readonly defaultEnabled: false
  readonly buildPrompt: (locale: MaintenanceLocale) => string
}

const READ_ONLY_GUARD = {
  en: [
    "STRICT RULES:",
    "- Strictly read-only: Do not modify any files, do not apply patches, and never commit or push changes.",
    "- Strictly offline: Do not make external network requests, web fetches, or registry lookups.",
    "- Return a concise Markdown report with file paths, line numbers, severity, and actionable recommendations for human review.",
  ].join("\n"),
  vi: [
    "QUY TẮC NGHIÊM NGẶT:",
    "- Chỉ đọc tuyệt đối: Không sửa file, không áp dụng patch, không commit hoặc push bất kỳ thay đổi nào.",
    "- Hoàn toàn ngoại tuyến: Không gọi mạng ngoài, không truy cập web hay registry từ xa.",
    "- Trả về báo cáo Markdown ngắn gọn gồm đường dẫn file, số dòng, mức độ nghiêm trọng và đề xuất để con người xem xét.",
  ].join("\n"),
} as const

export const MAINTENANCE_PRESETS: readonly MaintenancePreset[] = [
  {
    id: "weekly-security-audit",
    title: {
      en: "Weekly Security Audit",
      vi: "Kiểm tra bảo mật hàng tuần",
    },
    description: {
      en: "Read-only weekly scan of recently changed files for vulnerabilities, hardcoded secrets, input validation gaps, and local-only egress compliance.",
      vi: "Quét chỉ đọc hàng tuần các file mới thay đổi để phát hiện lỗ hổng, khóa bí mật nhúng cứng, thiếu kiểm tra đầu vào và tuân thủ giới hạn kết nối cục bộ.",
    },
    cron: "0 9 * * 1",
    subagent: "security-auditor",
    skills: ["security-and-hardening"],
    readOnly: true,
    defaultEnabled: false,
    buildPrompt: (locale) => {
      if (locale === "vi") {
        return [
          "Thực hiện kiểm tra bảo mật chỉ đọc trên các file thay đổi gần đây trong repository cục bộ.",
          "Tập trung kiểm tra:",
          "1. Lỗ hổng bảo mật phổ biến (injection, path traversal, auth/permission bypass, unsafe deserialization).",
          "2. Bí mật nhúng cứng (API keys, tokens, mật khẩu, private keys).",
          "3. Khoảng trống kiểm tra dữ liệu đầu vào tại các ranh giới API/CLI/schema.",
          "4. Tuân thủ chính sách chỉ kết nối cục bộ (phát hiện lời gọi egress ra ngoài không mong muốn).",
          "",
          READ_ONLY_GUARD.vi,
        ].join("\n")
      }
      return [
        "Run a read-only security audit on recently changed files in the local repository.",
        "Focus areas:",
        "1. Common security vulnerabilities (injection, path traversal, auth/permission bypass, unsafe deserialization).",
        "2. Hardcoded secrets (API keys, tokens, passwords, private keys).",
        "3. Input validation gaps at API, CLI, and schema boundaries.",
        "4. Local-only egress compliance (flag unexpected outbound network calls).",
        "",
        READ_ONLY_GUARD.en,
      ].join("\n")
    },
  },
  {
    id: "weekly-code-hygiene",
    title: {
      en: "Weekly Code Hygiene",
      vi: "Vệ sinh mã nguồn hàng tuần",
    },
    description: {
      en: "Read-only weekly review of recent commits for complexity hotspots, duplication, anti-patterns, and .simplifyignore-respecting refactor proposals.",
      vi: "Đánh giá chỉ đọc hàng tuần các commit gần đây để tìm điểm nóng độ phức tạp, mã trùng lặp, anti-pattern và đề xuất tái cấu trúc tôn trọng .simplifyignore.",
    },
    cron: "0 10 * * 3",
    subagent: "code-reviewer",
    skills: ["code-review-and-quality", "code-simplification"],
    readOnly: true,
    defaultEnabled: false,
    buildPrompt: (locale) => {
      if (locale === "vi") {
        return [
          "Thực hiện rà soát vệ sinh mã nguồn chỉ đọc trên các commit gần đây trong repository cục bộ.",
          "Tập trung kiểm tra:",
          "1. Điểm nóng độ phức tạp (hàm quá dài, lồng nhau sâu, luồng điều khiển rối).",
          "2. Mã trùng lặp và cơ hội tái sử dụng hợp lý.",
          "3. Anti-pattern và vi phạm quy ước dự án.",
          "4. Đề xuất tái cấu trúc nhỏ gọn, tôn trọng danh sách loại trừ trong `.simplifyignore` nếu tồn tại.",
          "",
          READ_ONLY_GUARD.vi,
        ].join("\n")
      }
      return [
        "Run a read-only code hygiene review on recent commits in the local repository.",
        "Focus areas:",
        "1. Complexity hotspots (overlong functions, deep nesting, tangled control flow).",
        "2. Code duplication and sensible consolidation opportunities.",
        "3. Anti-patterns and project style violations.",
        "4. Scoped refactor proposals that respect `.simplifyignore` exclusions when present.",
        "",
        READ_ONLY_GUARD.en,
      ].join("\n")
    },
  },
  {
    id: "weekly-test-coverage",
    title: {
      en: "Weekly Test Coverage",
      vi: "Kiểm tra độ phủ test hàng tuần",
    },
    description: {
      en: "Read-only weekly analysis identifying untested branches and modules, missing regression tests, and flaky test smells.",
      vi: "Phân tích chỉ đọc hàng tuần để xác định nhánh và module chưa có test, thiếu regression test và dấu hiệu test không ổn định.",
    },
    cron: "0 10 * * 5",
    subagent: "test-engineer",
    skills: ["test-driven-development"],
    readOnly: true,
    defaultEnabled: false,
    buildPrompt: (locale) => {
      if (locale === "vi") {
        return [
          "Thực hiện phân tích độ phủ và chất lượng test chỉ đọc trên repository cục bộ.",
          "Tập trung kiểm tra:",
          "1. Các nhánh logic và module mới hoặc trọng yếu chưa có unit/integration test.",
          "2. Thiếu regression test cho các bug fix gần đây.",
          "3. Dấu hiệu test dễ lỗi ngẫu nhiên (phụ thuộc thời gian thực, thứ tự chạy, trạng thái dùng chung).",
          "4. Đề xuất danh sách test case ưu tiên cần bổ sung.",
          "",
          READ_ONLY_GUARD.vi,
        ].join("\n")
      }
      return [
        "Run a read-only test coverage and quality analysis on the local repository.",
        "Focus areas:",
        "1. Untested branches and recently changed or critical modules lacking unit/integration tests.",
        "2. Missing regression tests for recent bug fixes.",
        "3. Flaky test smells (wall-clock timing, order dependence, shared mutable state).",
        "4. Prioritized list of recommended test cases to add.",
        "",
        READ_ONLY_GUARD.en,
      ].join("\n")
    },
  },
  {
    id: "monthly-deprecation-check",
    title: {
      en: "Monthly Deprecation Check",
      vi: "Kiểm tra mã lỗi thời hàng tháng",
    },
    description: {
      en: "Offline monthly read-only audit of local package.json/lockfile deprecated markers, TODO/FIXME/DEPRECATED comments, and migration risks.",
      vi: "Kiểm toán ngoại tuyến chỉ đọc hàng tháng đối với đánh dấu deprecated trong package.json/lockfile cục bộ, ghi chú TODO/FIXME/DEPRECATED và rủi ro nâng cấp.",
    },
    cron: "0 9 1 * *",
    subagent: "code-reviewer",
    skills: ["deprecation-and-migration"],
    readOnly: true,
    defaultEnabled: false,
    buildPrompt: (locale) => {
      if (locale === "vi") {
        return [
          "Thực hiện kiểm toán mã và phụ thuộc lỗi thời hoàn toàn ngoại tuyến, chỉ đọc trên repository cục bộ.",
          "Tập trung kiểm tra:",
          "1. Các đánh dấu deprecated có sẵn trong `package.json` và lockfile cục bộ (tuyệt đối không truy vấn registry từ xa).",
          "2. Ghi chú `TODO`, `FIXME`, và `DEPRECATED` tồn đọng trong mã nguồn.",
          "3. API nội bộ đánh dấu `@deprecated` vẫn còn nơi gọi và rủi ro khi di chuyển/nâng cấp.",
          "",
          READ_ONLY_GUARD.vi,
        ].join("\n")
      }
      return [
        "Run a strictly offline, read-only deprecation audit on the local repository.",
        "Focus areas:",
        "1. Deprecated markers already present in local `package.json` and lockfiles (zero remote registry queries).",
        "2. Stale `TODO`, `FIXME`, and `DEPRECATED` comments across the codebase.",
        "3. Internal `@deprecated` APIs still referenced by callers and associated migration risks.",
        "",
        READ_ONLY_GUARD.en,
      ].join("\n")
    },
  },
] as const

export function getMaintenancePreset(id: string): MaintenancePreset | undefined {
  return MAINTENANCE_PRESETS.find((preset) => preset.id === id)
}

export function buildAutomationCreateInput(
  preset: MaintenancePreset,
  options?: { readonly locale?: MaintenanceLocale; readonly tz?: string },
): CreateInput {
  const locale = options?.locale ?? "en"
  const tz = options?.tz

  return {
    name: preset.title[locale],
    trigger: {
      type: "cron",
      cron: preset.cron,
      ...(tz ? { tz } : {}),
    },
    action: {
      type: "prompt",
      prompt: preset.buildPrompt(locale),
      to: {
        subagent: Agent.ID.make(preset.subagent),
      },
    },
  }
}

export function formatPresetsSummary(locale: MaintenanceLocale): string {
  const header =
    locale === "vi"
      ? "| ID | Tiêu đề | Lịch (Cron) | Subagent | Chế độ | Mặc định |\n| --- | --- | --- | --- | --- | --- |"
      : "| ID | Title | Schedule (Cron) | Subagent | Mode | Default |\n| --- | --- | --- | --- | --- | --- |"

  const modeLabel = locale === "vi" ? "chỉ đọc" : "read-only"
  const defaultLabel = locale === "vi" ? "tắt (opt-in)" : "disabled (opt-in)"

  const rows = MAINTENANCE_PRESETS.map(
    (preset) =>
      `| \`${preset.id}\` | ${preset.title[locale]} | \`${preset.cron}\` | \`${preset.subagent}\` | ${modeLabel} | ${defaultLabel} |`,
  )

  return [header, ...rows].join("\n")
}
