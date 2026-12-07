import type { CommandEditor } from "@codevista/plugin/effect/command"
import type { Context } from "@codevista/plugin/effect/plugin"
import { Agent } from "@codevista/schema/agent"
import { Effect } from "effect"
import {
  MAINTENANCE_PRESETS,
  buildAutomationCreateInput,
  formatPresetsSummary,
  getMaintenancePreset,
  type MaintenancePreset,
} from "./automations.js"
import { WORKFLOW_SKILLS } from "./generated-skills.js"
import {
  COMPACT_CORE_SKILLS,
  buildLocaleDirective,
  resolveOutputLocale,
  type ResolvedWorkflowSettings,
} from "./profiles.js"
import type { WorkflowLocale } from "./state.js"

export const CLI_ALIAS_COMMAND_NAMES = [
  "plan",
  "grill-me",
  "learn",
  "boost",
  "teamwork",
  "schedule",
  "gate",
  "skills",
  "agents",
] as const

export interface CliAliasCommandDeps {
  readonly editor: CommandEditor
  readonly ctx: Context
  readonly getSettings: () => ResolvedWorkflowSettings
}

const DESCRIPTIONS_EN: Readonly<Record<(typeof CLI_ALIAS_COMMAND_NAMES)[number], string>> = {
  plan: "Switch to read-only plan mode and draft a step-by-step plan",
  "grill-me": "Run a focused architecture and requirements clarification interview",
  learn: "Capture a durable lesson or convention into .codevista/ or AGENTS.md",
  boost: "Run deep multi-perspective analysis and doubt-driven verification",
  teamwork: "Decompose work into independent slices for parallel specialist subagents",
  schedule: "List, install, or design offline read-only maintenance cron automations",
  gate: "Run offline secret scan and quality gate checks via workflow_gate",
  skills: "Show active workflow profile and bundled skill counts",
  agents: "List all 12 built-in primary and specialist subagents",
}

const DESCRIPTIONS_VI: Readonly<Record<(typeof CLI_ALIAS_COMMAND_NAMES)[number], string>> = {
  plan: "Chuyển sang chế độ chỉ đọc plan và lập kế hoạch từng bước",
  "grill-me": "Phỏng vấn ngắn gọn để làm rõ kiến trúc và yêu cầu trước khi sửa mã",
  learn: "Ghi nhận bài học hoặc quy ước bền vững vào .codevista/ hoặc AGENTS.md",
  boost: "Phân tích đa góc nhìn chuyên sâu và kiểm chứng phản biện nghiêm ngặt",
  teamwork: "Chia tác vụ thành các phần độc lập để ủy quyền song song cho subagent",
  schedule: "Liệt kê, cài đặt hoặc thiết kế lịch cron bảo trì chỉ đọc ngoại tuyến",
  gate: "Chạy quét bí mật và cổng kiểm tra chất lượng ngoại tuyến qua workflow_gate",
  skills: "Hiển thị profile quy trình hiện tại và số lượng kỹ năng tích hợp",
  agents: "Liệt kê 12 agent tích hợp (primary và subagent chuyên gia)",
}

interface BuiltinAgentEntry {
  readonly id: string
  readonly group: "primary" | "internal" | "subagent" | "specialist"
  readonly access: "read-only" | "writer" | "internal"
}

const BUILTIN_AGENTS: readonly BuiltinAgentEntry[] = [
  { id: "build", group: "primary", access: "writer" },
  { id: "plan", group: "primary", access: "read-only" },
  { id: "compaction", group: "internal", access: "internal" },
  { id: "title", group: "internal", access: "internal" },
  { id: "summary", group: "internal", access: "internal" },
  { id: "general", group: "subagent", access: "writer" },
  { id: "explore", group: "subagent", access: "read-only" },
  { id: "code-reviewer", group: "specialist", access: "read-only" },
  { id: "security-auditor", group: "specialist", access: "read-only" },
  { id: "accessibility-auditor", group: "specialist", access: "read-only" },
  { id: "web-performance-auditor", group: "specialist", access: "read-only" },
  { id: "test-engineer", group: "specialist", access: "writer" },
]

function descriptionFor(name: (typeof CLI_ALIAS_COMMAND_NAMES)[number], locale: WorkflowLocale): string {
  return locale === "vi" ? DESCRIPTIONS_VI[name] : DESCRIPTIONS_EN[name]
}

function appendDirective(body: string, locale: WorkflowLocale): string {
  const directive = buildLocaleDirective(locale)

  if (!directive) return body

  return `${body}\n\n${directive}`
}

function planUsageText(locale: WorkflowLocale): string {
  if (locale === "vi") {
    return [
      "Cách dùng `/plan <mục tiêu>`:",
      "- Chuyển phiên hiện tại sang agent `plan` (chỉ đọc, không sửa tệp mã nguồn).",
      "- Soạn kế hoạch triển khai từng bước có tiêu chí kiểm chứng bằng `spec-driven-development` và `planning-and-task-breakdown`.",
      "- Ví dụ: `/plan Thiết kế lớp xác thực phiên ngoại tuyến`",
    ].join("\n")
  }

  return [
    "Usage `/plan <objective>`:",
    "- Switches the active session agent to read-only `plan` mode (no source edits).",
    "- Drafts a structured step-by-step plan with acceptance criteria using `spec-driven-development` and `planning-and-task-breakdown`.",
    "- Example: `/plan Design offline workspace indexing`",
  ].join("\n")
}

function buildPlanPrompt(objective: string, locale: WorkflowLocale): string {
  return appendDirective(
    [
      `Enter structured read-only planning mode for: ${objective}`,
      "",
      "1. Do NOT modify or write source files; stay strictly in read-only planning mode.",
      "2. Inspect relevant files first, then apply `spec-driven-development` and `planning-and-task-breakdown`.",
      "3. Produce a clear step-by-step plan with ordered slices, affected file paths, risks, and verification commands.",
    ].join("\n"),
    locale,
  )
}

function buildGrillMePrompt(focus: string, locale: WorkflowLocale): string {
  const target = focus || "the current task and architecture decisions"

  return appendDirective(
    [
      `Conduct a focused architecture and requirements interview for: ${target}`,
      "",
      "1. Ask concise, prioritized clarifying questions (one small batch of 2-4 concrete questions at a time).",
      "2. Focus on unresolved design trade-offs, boundaries, edge cases, failure modes, and acceptance criteria.",
      "3. Do NOT write implementation code until the critical ambiguities are resolved with the user.",
    ].join("\n"),
    locale,
  )
}

function buildLearnPrompt(topic: string, locale: WorkflowLocale): string {
  const subject = topic || "the key lesson or troubleshooting pattern from this session"

  return appendDirective(
    [
      `Capture a durable offline convention or troubleshooting rule for: ${subject}`,
      "",
      "1. Distill the root cause, invariant, and reusable rule concisely without external URLs or cloud dependencies.",
      "2. Propose the exact target location under `.codevista/` (for example `.codevista/skills/` or `.codevista/codevista.jsonc`) or `AGENTS.md` and show the proposed content.",
      "3. **ASK FOR EXPLICIT USER CONFIRMATION** before creating or modifying any file.",
    ].join("\n"),
    locale,
  )
}

function buildBoostPrompt(objective: string, locale: WorkflowLocale): string {
  const target = objective || "the current engineering task"

  return appendDirective(
    [
      `Engage deep multi-perspective analysis and rigorous verification for: ${target}`,
      "",
      "1. Analyze architectural options, invariants, and failure modes from multiple perspectives before editing.",
      "2. Apply `doubt-driven-development`: challenge assumptions with fresh adversarial checks against edge cases and regressions.",
      "3. Verify every claim strictly against observed file contents, typechecks, lint, and tests before concluding.",
    ].join("\n"),
    locale,
  )
}

function buildTeamworkPrompt(objective: string, locale: WorkflowLocale): string {
  const target = objective || "the current multi-part objective"

  return appendDirective(
    [
      `Coordinate parallel specialist subagent delegation for: ${target}`,
      "",
      "1. Decompose the objective into independent, non-overlapping slices with clear ownership and completion criteria.",
      "2. Delegate read-only analysis and scoped tasks to built-in specialists (`explore`, `code-reviewer`, `security-auditor`, `accessibility-auditor`, `web-performance-auditor`, `test-engineer`, `general`) without overlapping file writes.",
      "3. Synthesize findings and run final verification checks once subagents complete.",
    ].join("\n"),
    locale,
  )
}

function buildScheduleDesignPrompt(request: string, locale: WorkflowLocale): string {
  return appendDirective(
    [
      `Help design a local, read-only cron automation for: ${request}`,
      "",
      "1. Keep the proposed automation strictly offline (zero external network calls, registries, or webhooks) and read-only.",
      "2. Specify a standard 5-field cron schedule, target read-only subagent (`code-reviewer`, `security-auditor`, or `test-engineer`), and scoped prompt.",
      "3. Remind the user they can install built-in presets anytime via `/schedule install <preset-id|all>`.",
    ].join("\n"),
    locale,
  )
}

function buildGatePrompt(args: string, locale: WorkflowLocale): string {
  const scopeNote = args ? `Requested scope/reports: ${args}` : "Run the default staged secret scan (`mode: \"secrets\"`)."

  return appendDirective(
    [
      "Run an offline security and quality gate check using the built-in `workflow_gate` tool.",
      scopeNote,
      "",
      "1. Invoke `workflow_gate` with `mode: \"secrets\"` (and `semgrep` / `axe` modes if local report paths were provided).",
      "2. **NEVER print raw secret tokens or credential values** in your response; report only redacted findings, file:line, rule IDs, and exit status.",
      "3. Summarize pass/fail blockers and concrete remediation steps.",
    ].join("\n"),
    locale,
  )
}

export function formatSkillsSummary(settings: ResolvedWorkflowSettings, locale: WorkflowLocale): string {
  const total = WORKFLOW_SKILLS.length
  const activeSkills =
    settings.profile === "off"
      ? []
      : WORKFLOW_SKILLS.filter((skill) => !settings.disabledSkills.has(skill.id))
  const autoCount =
    settings.profile === "compact"
      ? activeSkills.filter((skill) => COMPACT_CORE_SKILLS.has(skill.id)).length
      : activeSkills.length
  const manualCount = activeSkills.length - autoCount

  if (locale === "vi") {
    return [
      `Tóm tắt kỹ năng quy trình (profile: \`${settings.profile}\`, locale: \`${settings.outputLocale}\`):`,
      `- Tổng kỹ năng tích hợp: ${total}`,
      `- Đang bật: ${activeSkills.length} (tự định tuyến: ${autoCount}, gọi thủ công: ${manualCount}, tắt qua \`disabledSkills\`: ${settings.disabledSkills.size})`,
      "- Để đổi profile (`full` | `compact` | `off`), cập nhật `workflows.profile` trong `codevista.json` (hoặc chạy `codevista skills list`).",
    ].join("\n")
  }

  return [
    `Workflow skills summary (profile: \`${settings.profile}\`, outputLocale: \`${settings.outputLocale}\`):`,
    `- Bundled skills total: ${total}`,
    `- Active: ${activeSkills.length} (auto-routed: ${autoCount}, manual: ${manualCount}, disabled via \`disabledSkills\`: ${settings.disabledSkills.size})`,
    "- Switch profile (`full` | `compact` | `off`) under `workflows.profile` in `codevista.json` (or inspect via `codevista skills list`).",
  ].join("\n")
}

export function formatAgentsSummary(settings: ResolvedWorkflowSettings, locale: WorkflowLocale): string {
  const isVi = locale === "vi"

  const formatAccess = (entry: BuiltinAgentEntry): string => {
    if (entry.access === "internal") return isVi ? "nội bộ" : "internal"
    if (entry.access === "read-only") return isVi ? "chỉ đọc" : "read-only"
    return isVi ? "ghi tệp" : "writer"
  }

  const lines = BUILTIN_AGENTS.map((entry) => {
    const disabledByProfile = entry.group === "specialist" && settings.profile === "off"
    const disabledByList = entry.group === "specialist" && settings.disabledAgents.has(entry.id)
    const statusSuffix =
      disabledByProfile || disabledByList ? (isVi ? " — đã tắt" : " — disabled") : ""

    return `- \`${entry.id}\` (${entry.group}, ${formatAccess(entry)})${statusSuffix}`
  })

  const header = isVi
    ? `12 built-in agents (profile quy trình: \`${settings.profile}\`):`
    : `12 built-in agents (workflows profile: \`${settings.profile}\`):`

  return [header, ...lines].join("\n")
}

type ParsedScheduleArgs =
  | { readonly kind: "list" }
  | { readonly kind: "install"; readonly target: string }
  | { readonly kind: "missing_install_target" }
  | { readonly kind: "design"; readonly text: string }

function parseScheduleArgs(raw: string): ParsedScheduleArgs {
  const trimmed = raw.trim()

  if (!trimmed || trimmed.toLowerCase() === "list") return { kind: "list" }

  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/)

  if (!match) return { kind: "list" }

  const first = match[1].toLowerCase()
  const rest = (match[2] ?? "").trim()

  if (first !== "install") return { kind: "design", text: trimmed }
  if (!rest) return { kind: "missing_install_target" }

  return { kind: "install", target: rest }
}

function resolvePresets(target: string): readonly MaintenancePreset[] | undefined {
  const normalized = target.toLowerCase()

  if (normalized === "all") return MAINTENANCE_PRESETS

  const matched = getMaintenancePreset(normalized)

  return matched ? [matched] : undefined
}

function formatScheduleListText(locale: WorkflowLocale): string {
  const heading =
    locale === "vi"
      ? "Các lịch cron bảo trì chỉ đọc ngoại tuyến (tắt mặc định, dùng `/schedule install <preset-id|all>` hoặc `/workflow automations`):"
      : "Offline read-only maintenance cron presets (opt-in; use `/schedule install <preset-id|all>` or `/workflow automations`):"

  return `${heading}\n\n${formatPresetsSummary(locale)}`
}

/** Registers the 9 Antigravity CLI-style slash command aliases on the provided CommandEditor. */
export function registerCliAliasCommands(deps: CliAliasCommandDeps): void {
  const { editor, ctx, getSettings } = deps
  const initialLocale = resolveOutputLocale(getSettings().outputLocale)

  editor.add({
    name: "plan",
    description: descriptionFor("plan", initialLocale),
    execute: (input) =>
      Effect.gen(function* () {
        const locale = resolveOutputLocale(getSettings().outputLocale)
        const objective = input.prompt.text.trim()

        if (!objective) {
          yield* ctx.session.synthetic({
            sessionID: input.sessionID,
            text: planUsageText(locale),
            description: locale === "vi" ? "Hướng dẫn lệnh /plan" : "Plan command usage",
            metadata: { source: "workflow-cli", command: "plan" },
            delivery: input.delivery,
            resume: false,
          })
          return
        }

        yield* ctx.session
          .switchAgent({ sessionID: input.sessionID, agent: Agent.ID.make("plan") })
          .pipe(Effect.catchCause(() => Effect.void))

        yield* ctx.session.prompt({
          ...input.prompt,
          sessionID: input.sessionID,
          text: buildPlanPrompt(objective, locale),
          metadata: { source: "workflow-cli", command: "plan" },
          delivery: input.delivery,
        })
      }).pipe(Effect.asVoid),
  })

  editor.add({
    name: "grill-me",
    description: descriptionFor("grill-me", initialLocale),
    execute: (input) =>
      ctx.session
        .prompt({
          ...input.prompt,
          sessionID: input.sessionID,
          text: buildGrillMePrompt(input.prompt.text.trim(), resolveOutputLocale(getSettings().outputLocale)),
          metadata: { source: "workflow-cli", command: "grill-me" },
          delivery: input.delivery,
        })
        .pipe(Effect.asVoid),
  })

  editor.add({
    name: "learn",
    description: descriptionFor("learn", initialLocale),
    execute: (input) =>
      ctx.session
        .prompt({
          ...input.prompt,
          sessionID: input.sessionID,
          text: buildLearnPrompt(input.prompt.text.trim(), resolveOutputLocale(getSettings().outputLocale)),
          metadata: { source: "workflow-cli", command: "learn" },
          delivery: input.delivery,
        })
        .pipe(Effect.asVoid),
  })

  editor.add({
    name: "boost",
    description: descriptionFor("boost", initialLocale),
    execute: (input) =>
      ctx.session
        .prompt({
          ...input.prompt,
          sessionID: input.sessionID,
          text: buildBoostPrompt(input.prompt.text.trim(), resolveOutputLocale(getSettings().outputLocale)),
          metadata: { source: "workflow-cli", command: "boost" },
          delivery: input.delivery,
        })
        .pipe(Effect.asVoid),
  })

  editor.add({
    name: "teamwork",
    description: descriptionFor("teamwork", initialLocale),
    execute: (input) =>
      ctx.session
        .prompt({
          ...input.prompt,
          sessionID: input.sessionID,
          text: buildTeamworkPrompt(input.prompt.text.trim(), resolveOutputLocale(getSettings().outputLocale)),
          metadata: { source: "workflow-cli", command: "teamwork" },
          delivery: input.delivery,
        })
        .pipe(Effect.asVoid),
  })

  editor.add({
    name: "schedule",
    description: descriptionFor("schedule", initialLocale),
    execute: (input) =>
      Effect.gen(function* () {
        const locale = resolveOutputLocale(getSettings().outputLocale)
        const parsed = parseScheduleArgs(input.prompt.text)

        if (parsed.kind === "list") {
          yield* ctx.session.synthetic({
            sessionID: input.sessionID,
            text: formatScheduleListText(locale),
            description: locale === "vi" ? "Danh sách preset lịch cron bảo trì" : "Maintenance cron presets",
            metadata: { source: "workflow-cli", command: "schedule", action: "list" },
            delivery: input.delivery,
            resume: false,
          })
          return
        }

        if (parsed.kind === "missing_install_target") {
          const ids = MAINTENANCE_PRESETS.map((preset) => preset.id).join(", ")
          return yield* Effect.fail(
            new Error(
              locale === "vi"
                ? `Thiếu ID preset cho \`/schedule install <${ids}|all>\`.`
                : `Missing preset ID for \`/schedule install <${ids}|all>\`.`,
            ),
          )
        }

        if (parsed.kind === "design") {
          yield* ctx.session.prompt({
            ...input.prompt,
            sessionID: input.sessionID,
            text: buildScheduleDesignPrompt(parsed.text, locale),
            metadata: { source: "workflow-cli", command: "schedule", action: "design" },
            delivery: input.delivery,
          })
          return
        }

        const selected = resolvePresets(parsed.target)

        if (!selected) {
          const validIds = MAINTENANCE_PRESETS.map((preset) => preset.id).join(", ")
          return yield* Effect.fail(
            new Error(
              locale === "vi"
                ? `Preset không hợp lệ '${parsed.target}'. Chọn một trong: ${validIds}, hoặc 'all'.`
                : `Unknown schedule preset '${parsed.target}'. Choose one of: ${validIds}, or 'all'.`,
            ),
          )
        }

        const installed: { readonly id: string; readonly name: string; readonly cron: string; readonly automationID: string }[] = []

        for (const preset of selected) {
          const created = yield* ctx.experimental.automation.create(buildAutomationCreateInput(preset, { locale }))
          installed.push({
            id: preset.id,
            name: created.name,
            cron: preset.cron,
            automationID: created.id,
          })
        }

        const lines = installed.map(
          (item) => `- \`${item.id}\` (${item.name}, cron \`${item.cron}\`, id \`${item.automationID}\`)`,
        )
        const header =
          locale === "vi"
            ? `Đã cài đặt ${installed.length} lịch cron bảo trì chỉ đọc:`
            : `Installed ${installed.length} read-only maintenance cron automation${installed.length === 1 ? "" : "s"}:`

        yield* ctx.session.synthetic({
          sessionID: input.sessionID,
          text: `${header}\n${lines.join("\n")}`,
          description:
            locale === "vi"
              ? `Đã cài đặt ${installed.length} lịch cron bảo trì`
              : `Installed ${installed.length} maintenance schedule(s)`,
          metadata: { source: "workflow-cli", command: "schedule", action: "install" },
          delivery: input.delivery,
          resume: false,
        })
      }).pipe(Effect.asVoid),
  })

  editor.add({
    name: "gate",
    description: descriptionFor("gate", initialLocale),
    execute: (input) =>
      ctx.session
        .prompt({
          ...input.prompt,
          sessionID: input.sessionID,
          text: buildGatePrompt(input.prompt.text.trim(), resolveOutputLocale(getSettings().outputLocale)),
          metadata: { source: "workflow-cli", command: "gate" },
          delivery: input.delivery,
        })
        .pipe(Effect.asVoid),
  })

  editor.add({
    name: "skills",
    description: descriptionFor("skills", initialLocale),
    execute: (input) =>
      Effect.gen(function* () {
        const settings = getSettings()
        const locale = resolveOutputLocale(settings.outputLocale)

        yield* ctx.session.synthetic({
          sessionID: input.sessionID,
          text: formatSkillsSummary(settings, locale),
          description: locale === "vi" ? "Tóm tắt kỹ năng quy trình" : "Workflow skills summary",
          metadata: { source: "workflow-cli", command: "skills" },
          delivery: input.delivery,
          resume: false,
        })
      }).pipe(Effect.asVoid),
  })

  editor.add({
    name: "agents",
    description: descriptionFor("agents", initialLocale),
    execute: (input) =>
      Effect.gen(function* () {
        const settings = getSettings()
        const locale = resolveOutputLocale(settings.outputLocale)

        yield* ctx.session.synthetic({
          sessionID: input.sessionID,
          text: formatAgentsSummary(settings, locale),
          description: locale === "vi" ? "Danh sách 12 agent tích hợp" : "Built-in agents summary",
          metadata: { source: "workflow-cli", command: "agents" },
          delivery: input.delivery,
          resume: false,
        })
      }).pipe(Effect.asVoid),
  })
}
