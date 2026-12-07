export * as WorkflowCommandsPlugin from "./commands.js"

import { isDeepStrictEqual } from "node:util"
import { define } from "@codevista/plugin/effect/plugin"
import { Clock, Effect, Option, Stream } from "effect"
import { Config } from "../../config.js"
import { WORKFLOW_COMMANDS, type BundledCommand } from "./generated-commands.js"
import {
  MAINTENANCE_PRESETS,
  buildAutomationCreateInput,
  formatPresetsSummary,
  getMaintenancePreset,
} from "./automations.js"
import { registerCliAliasCommands } from "./cli-commands.js"
import { setSimplifyGuardActive } from "./hooks.js"
import {
  buildLocaleDirective,
  readWorkflowSettings,
  resolveOutputLocale,
  type ResolvedWorkflowSettings,
  type WorkflowApprovalMode,
} from "./profiles.js"
import {
  abortWorkflow,
  approveWorkflow,
  createWorkflowState,
  decodeWorkflowState,
  formatWorkflowStatus,
  pauseWorkflow,
  resumeWorkflow,
  workflowStorageKey,
  type WorkflowLocale,
  type WorkflowState,
} from "./state.js"

export type ParsedWorkflowCommand =
  | { readonly kind: "help" }
  | { readonly kind: "feature"; readonly objective: string }
  | { readonly kind: "bugfix"; readonly objective: string }
  | { readonly kind: "maintain"; readonly scope: string }
  | { readonly kind: "migrate"; readonly objective: string }
  | { readonly kind: "approve" }
  | { readonly kind: "status" }
  | { readonly kind: "pause"; readonly reason?: string }
  | { readonly kind: "resume" }
  | { readonly kind: "abort"; readonly reason?: string }
  | { readonly kind: "automations"; readonly action: "list" }
  | { readonly kind: "automations"; readonly action: "install"; readonly target: string }
  | { readonly kind: "missing_automation_target" }
  | { readonly kind: "missing_objective"; readonly subcommand: "feature" | "bugfix" | "migrate" }
  | { readonly kind: "unknown"; readonly subcommand: string }

const DESCRIPTIONS_VI: Readonly<Record<string, string>> = {
  spec: "Bắt đầu phát triển theo đặc tả — viết SPEC.md có cấu trúc trước khi viết mã",
  planning: "Chia nhỏ công việc thành các tác vụ có thể kiểm chứng và thứ tự phụ thuộc",
  constraints: "Thiết lập và kiểm tra chuẩn chất lượng dự án (CONSTRAINTS.md)",
  build: "Triển khai từng phần theo TDD — thêm \"auto\" để chạy trọn bộ kế hoạch sau khi phê duyệt",
  test: "Chạy quy trình TDD — viết test thất bại trước, triển khai, kiểm chứng (Prove-It cho sửa lỗi)",
  review: "Đánh giá mã nguồn 5 trục (đúng đắn, dễ đọc, kiến trúc, bảo mật, hiệu năng) bằng code-reviewer",
  "code-simplify": "Đơn giản hóa mã nguồn giữ nguyên hành vi và tôn trọng .simplifyignore",
  a11y: "Kiểm tra khả năng tiếp cận (WCAG) qua persona accessibility-auditor",
  webperf: "Kiểm tra hiệu năng web (Core Web Vitals) qua persona web-performance-auditor",
  ship: "Chạy danh sách kiểm tra trước phát hành song song nhiều persona và ra quyết định GO/NO-GO",
  workflow:
    "Điều phối quy trình SDLC bán tự động [feature|bugfix|maintain|migrate|approve|status|pause|resume|abort|automations]",
}

const WORKFLOW_DESCRIPTION_EN =
  "Orchestrate semi-auto SDLC pipelines [feature|bugfix|maintain|migrate|approve|status|pause|resume|abort|automations]"

export function parseWorkflowCommand(rawText: string): ParsedWorkflowCommand {
  const trimmed = rawText.trim()
  if (!trimmed) return { kind: "help" }

  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/)
  if (!match) return { kind: "help" }
  const subcommand = match[1].toLowerCase()
  const rest = (match[2] ?? "").trim()

  if (subcommand === "help") return { kind: "help" }
  if (subcommand === "approve") return { kind: "approve" }
  if (subcommand === "status") return { kind: "status" }
  if (subcommand === "resume") return { kind: "resume" }
  if (subcommand === "pause") return { kind: "pause", ...(rest ? { reason: rest } : {}) }
  if (subcommand === "abort") return { kind: "abort", ...(rest ? { reason: rest } : {}) }
  if (subcommand === "automations") {
    if (!rest || rest.toLowerCase() === "list") return { kind: "automations", action: "list" }

    const subMatch = rest.match(/^(\S+)(?:\s+([\s\S]*))?$/)
    const action = subMatch?.[1]?.toLowerCase()
    const target = (subMatch?.[2] ?? "").trim()

    if (action === "install") {
      if (!target) return { kind: "missing_automation_target" }
      return { kind: "automations", action: "install", target }
    }

    return { kind: "unknown", subcommand: `automations ${rest}` }
  }
  if (subcommand === "maintain") return { kind: "maintain", scope: rest || "entire repository" }
  if (subcommand === "feature" || subcommand === "bugfix" || subcommand === "migrate") {
    if (!rest) return { kind: "missing_objective", subcommand }
    return { kind: subcommand, objective: rest }
  }
  return { kind: "unknown", subcommand }
}

function appendCommandPrompt(command: BundledCommand, rawArgs: string, locale: WorkflowLocale): string {
  const args = rawArgs.trim()
  const base = augmentBundledPrompt(command)
  const interpolated = base.includes("$ARGUMENTS")
    ? base.replaceAll("$ARGUMENTS", () => args)
    : [base, args].filter(Boolean).join("\n\n")
  const directive = buildLocaleDirective(locale)
  return directive ? `${interpolated}\n\n${directive}` : interpolated
}

function augmentBundledPrompt(command: BundledCommand): string {
  if (command.name === "review") {
    return [
      command.prompt,
      "",
      "Use the `code-reviewer` persona alongside `code-review-and-quality` to produce the full 5-axis review (Critical, Required, Optional, Nit).",
    ].join("\n")
  }
  if (command.name === "code-simplify") {
    return [
      command.prompt,
      "",
      "Respect `.simplifyignore` rules at the repository root — skip any paths matched by `.simplifyignore`.",
    ].join("\n")
  }
  if (command.name === "ship") {
    return [
      command.prompt,
      "",
      "Fan out in parallel to `code-reviewer`, `security-auditor`, `test-engineer`, `accessibility-auditor`, and `web-performance-auditor` (as applicable for browser-facing changes), then synthesize a single GO/NO-GO decision.",
    ].join("\n")
  }
  return command.prompt
}

function commandDescription(command: BundledCommand, locale: WorkflowLocale): string {
  if (locale === "vi") return DESCRIPTIONS_VI[command.name] ?? command.description
  return command.description
}

function workflowHelpText(locale: WorkflowLocale): string {
  if (locale === "vi") {
    return [
      "Cách dùng `/workflow`:",
      "- `/workflow feature <mục tiêu>` — Lập đặc tả & kế hoạch, sau đó dừng chờ `/workflow approve`",
      "- `/workflow bugfix <mục tiêu>` — Tái hiện lỗi kiểu Prove-It TDD → sửa tối thiểu → cổng kiểm tra → review",
      "- `/workflow maintain [phạm vi]` — Kiểm tra chỉ đọc (`code-reviewer`, `security-auditor`, `test-engineer`), không sửa tệp",
      "- `/workflow migrate <mục tiêu>` — Khảo sát ngừng hỗ trợ & lập kế hoạch chuyển đổi, dừng chờ `/workflow approve`",
      "- `/workflow approve` — Phê duyệt kế hoạch và chạy vòng triển khai tự động → gate → review → `/ship`",
      "- `/workflow automations [list|install <preset-id|all>]` — Xem hoặc cài đặt lịch cron bảo trì chỉ đọc (opt-in)",
      "- `/workflow status | pause [lý do] | resume | abort [lý do] | help`",
    ].join("\n")
  }
  return [
    "Usage `/workflow`:",
    "- `/workflow feature <objective>` — Spec + planning, then pause for `/workflow approve`",
    "- `/workflow bugfix <objective>` — Prove-It TDD reproduction → minimal fix → quality gate → review",
    "- `/workflow maintain [scope]` — Strictly read-only audit (`code-reviewer`, `security-auditor`, `test-engineer`)",
    "- `/workflow migrate <objective>` — Deprecation/migration plan, then pause for `/workflow approve`",
    "- `/workflow approve` — Approve plan and execute build → `workflow_gate` → review → `/ship`",
    "- `/workflow automations [list|install <preset-id|all>]` — List or opt-in install read-only maintenance cron presets",
    "- `/workflow status | pause [reason] | resume | abort [reason] | help`",
  ].join("\n")
}

function withDirective(body: string, locale: WorkflowLocale): string {
  const directive = buildLocaleDirective(locale)
  return directive ? `${body}\n\n${directive}` : body
}

function buildFeaturePrompt(objective: string, approvalMode: WorkflowApprovalMode, locale: WorkflowLocale): string {
  if (approvalMode === "auto") {
    return withDirective(
      [
        `Start an autonomous feature workflow for: ${objective}`,
        "",
        "1. Invoke `spec-driven-development` to author/update `SPEC.md`.",
        "2. Invoke `planning-and-task-breakdown` to write `tasks/plan.md`.",
        "3. Execute `incremental-implementation` + `test-driven-development`, run `workflow_gate`, run parallel `code-reviewer` + `security-auditor`, and finish with `/ship` GO/NO-GO.",
      ].join("\n"),
      locale,
    )
  }
  return withDirective(
    [
      `Start a semi-auto feature workflow (Phase 1 — Spec & Plan) for: ${objective}`,
      "",
      "1. Invoke `spec-driven-development` to inspect the codebase and draft `SPEC.md` (or delta spec).",
      "2. Invoke `planning-and-task-breakdown` to create vertical slices with acceptance criteria in `tasks/plan.md`.",
      "3. **STOP FOR USER APPROVAL**: Do NOT implement code yet. Present the spec and plan clearly and ask the user to run `/workflow approve` to begin autonomous build -> gate -> review -> ship.",
    ].join("\n"),
    locale,
  )
}

function buildBugfixPrompt(objective: string, locale: WorkflowLocale): string {
  return withDirective(
    [
      `Start a bugfix workflow for: ${objective}`,
      "",
      "1. Invoke `debugging-and-error-recovery` + `test-driven-development` (Prove-It pattern): write a failing test reproducing the root cause first and verify it fails.",
      "2. Implement the minimal root-cause fix and confirm the failing test now passes.",
      "3. Run `workflow_gate` (secrets, tests, typecheck, lint) and conclude with `code-review-and-quality`.",
    ].join("\n"),
    locale,
  )
}

function buildMaintainPrompt(scope: string, locale: WorkflowLocale): string {
  return withDirective(
    [
      `Start a READ-ONLY maintenance audit workflow for scope: ${scope}`,
      "",
      "**STRICT READ-ONLY CONSTRAINT:** Do NOT edit, write, or commit any files without explicit user approval.",
      "",
      "1. Fan out read-only audits in parallel across `code-reviewer`, `security-auditor`, and `test-engineer`.",
      "2. Surface actionable findings categorized as Critical, Required, Optional, or Nit with exact `file:line` references.",
      "3. Recommend follow-up `/workflow feature`, `/workflow bugfix`, or `/code-simplify` commands without mutating the workspace.",
    ].join("\n"),
    locale,
  )
}

function buildMigratePrompt(objective: string, approvalMode: WorkflowApprovalMode, locale: WorkflowLocale): string {
  if (approvalMode === "auto") {
    return withDirective(
      [
        `Start an autonomous migration workflow for: ${objective}`,
        "",
        "1. Invoke `deprecation-and-migration` + `planning-and-task-breakdown`.",
        "2. Execute the migration plan incrementally with tests, `workflow_gate`, and 5-axis `code-reviewer` verification.",
      ].join("\n"),
      locale,
    )
  }
  return withDirective(
    [
      `Start a semi-auto migration workflow (Phase 1 — Migration Plan) for: ${objective}`,
      "",
      "1. Invoke `deprecation-and-migration` and `planning-and-task-breakdown` to map breaking changes, compatibility shims, and verification steps.",
      "2. **STOP FOR USER APPROVAL**: Do NOT mutate files yet. Present the migration plan and ask the user to run `/workflow approve` to execute.",
    ].join("\n"),
    locale,
  )
}

function buildApprovePrompt(state: WorkflowState, locale: WorkflowLocale): string {
  return withDirective(
    [
      `Workflow approved (${state.kind}: ${state.objective}). Execute Phase 2 autonomously:`,
      "",
      "1. Follow `incremental-implementation` and `test-driven-development` task by task from the approved plan (compatible with `/goal` autonomous continuation loops).",
      "2. After implementation, run `workflow_gate` (secret scan, typecheck, lint, tests) and resolve any blockers.",
      "3. Fan out parallel `code-reviewer` + `security-auditor` checks and synthesize a `/ship` GO/NO-GO decision.",
    ].join("\n"),
    locale,
  )
}

function settingsEqual(a: ResolvedWorkflowSettings, b: ResolvedWorkflowSettings): boolean {
  return (
    a.profile === b.profile &&
    a.approvalMode === b.approvalMode &&
    a.secretScan === b.secretScan &&
    a.simplifyIgnore === b.simplifyIgnore &&
    a.sddCache === b.sddCache &&
    a.outputLocale === b.outputLocale &&
    isDeepStrictEqual(Array.from(a.disabledSkills).toSorted(), Array.from(b.disabledSkills).toSorted()) &&
    isDeepStrictEqual(Array.from(a.disabledAgents).toSorted(), Array.from(b.disabledAgents).toSorted())
  )
}

export const Plugin = define({
  id: "codevista.workflow.commands",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service

    const loadSettings = Effect.fn("WorkflowCommandsPlugin.loadSettings")(function* () {
      const entries = yield* config.entries()
      return readWorkflowSettings(entries)
    })

    const state = {
      settings: yield* loadSettings(),
    }

    yield* ctx.event.subscribe({ types: ["config.updated"] }).pipe(
      Stream.runForEach(() =>
        loadSettings().pipe(
          Effect.flatMap((next) => {
            if (settingsEqual(state.settings, next)) return Effect.void
            state.settings = next
            return ctx.command.reload()
          }),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    const readState = Effect.fn("WorkflowCommandsPlugin.readState")(function* (sessionID: string) {
      return Option.getOrUndefined(decodeWorkflowState(yield* ctx.storage.get(workflowStorageKey(sessionID))))
    })

    const writeState = Effect.fn("WorkflowCommandsPlugin.writeState")(function* (
      sessionID: string,
      workflow: WorkflowState,
    ) {
      yield* ctx.storage.set(workflowStorageKey(sessionID), workflow)
    })

    yield* ctx.command.transform((editor) => {
      if (state.settings.profile === "off") return

      const locale = resolveOutputLocale(state.settings.outputLocale)

      for (const command of WORKFLOW_COMMANDS) {
        editor.add({
          name: command.name,
          description: commandDescription(command, locale),
          execute: (input) =>
            Effect.sync(() => {
              if (command.name === "code-simplify") {
                setSimplifyGuardActive(input.sessionID, true)
              }
            }).pipe(
              Effect.andThen(
                ctx.session.prompt({
                  ...input.prompt,
                  sessionID: input.sessionID,
                  text: appendCommandPrompt(command, input.prompt.text, resolveOutputLocale(state.settings.outputLocale)),
                  delivery: input.delivery,
                }),
              ),
              Effect.asVoid,
            ),
        })
      }

      editor.add({
        name: "workflow",
        description: locale === "vi" ? DESCRIPTIONS_VI.workflow : WORKFLOW_DESCRIPTION_EN,
        execute: (input) =>
          Effect.gen(function* () {
            const activeLocale = resolveOutputLocale(state.settings.outputLocale)
            const parsed = parseWorkflowCommand(input.prompt.text)
            const now = yield* Clock.currentTimeMillis

            if (parsed.kind === "help") {
              yield* ctx.session.synthetic({
                sessionID: input.sessionID,
                text: workflowHelpText(activeLocale),
                description: activeLocale === "vi" ? "Hướng dẫn lệnh /workflow" : "Workflow command usage",
                metadata: { source: "workflow" },
                delivery: input.delivery,
                resume: false,
              })
              return
            }

            if (parsed.kind === "missing_objective") {
              return yield* Effect.fail(
                new Error(
                  activeLocale === "vi"
                    ? `Thiếu mục tiêu cho \`/workflow ${parsed.subcommand} <mục tiêu>\`.`
                    : `Missing objective for \`/workflow ${parsed.subcommand} <objective>\`.`,
                ),
              )
            }

            if (parsed.kind === "missing_automation_target") {
              const ids = MAINTENANCE_PRESETS.map((preset) => preset.id).join(", ")
              return yield* Effect.fail(
                new Error(
                  activeLocale === "vi"
                    ? `Thiếu ID preset cho \`/workflow automations install <${ids}|all>\`.`
                    : `Missing preset ID for \`/workflow automations install <${ids}|all>\`.`,
                ),
              )
            }

            if (parsed.kind === "automations") {
              if (parsed.action === "list") {
                const heading =
                  activeLocale === "vi"
                    ? "Các preset cron bảo trì chỉ đọc (mặc định tắt, cài đặt tùy chọn qua `/workflow automations install <id|all>`):"
                    : "Opt-in read-only maintenance cron presets (disabled by default; install via `/workflow automations install <id|all>`):"

                yield* ctx.session.synthetic({
                  sessionID: input.sessionID,
                  text: `${heading}\n\n${formatPresetsSummary(activeLocale)}`,
                  description:
                    activeLocale === "vi"
                      ? "Danh sách preset automation bảo trì"
                      : "Workflow maintenance automation presets",
                  metadata: { source: "workflow", kind: "automations.list" },
                  delivery: input.delivery,
                  resume: false,
                })
                return
              }

              const target = parsed.target.toLowerCase()
              const selected =
                target === "all"
                  ? [...MAINTENANCE_PRESETS]
                  : (() => {
                      const matched = getMaintenancePreset(target)
                      return matched ? [matched] : undefined
                    })()

              if (!selected) {
                const validIds = MAINTENANCE_PRESETS.map((preset) => preset.id).join(", ")
                return yield* Effect.fail(
                  new Error(
                    activeLocale === "vi"
                      ? `Preset automation không hợp lệ '${parsed.target}'. Chọn một trong: ${validIds}, hoặc 'all'.`
                      : `Unknown automation preset '${parsed.target}'. Choose one of: ${validIds}, or 'all'.`,
                  ),
                )
              }

              const installed: { readonly id: string; readonly name: string; readonly cron: string; readonly automationID: string }[] = []

              for (const preset of selected) {
                const createInput = buildAutomationCreateInput(preset, { locale: activeLocale })
                const createdAutomation = yield* ctx.experimental.automation.create(createInput)
                installed.push({
                  id: preset.id,
                  name: createdAutomation.name,
                  cron: preset.cron,
                  automationID: createdAutomation.id,
                })
              }

              const lines = installed.map(
                (item) => `- \`${item.id}\` (${item.name}, cron \`${item.cron}\`, id \`${item.automationID}\`)`,
              )
              const header =
                activeLocale === "vi"
                  ? `Đã cài đặt ${installed.length} lịch cron bảo trì chỉ đọc:`
                  : `Installed ${installed.length} read-only maintenance cron automation${installed.length === 1 ? "" : "s"}:`

              yield* ctx.session.synthetic({
                sessionID: input.sessionID,
                text: `${header}\n${lines.join("\n")}`,
                description:
                  activeLocale === "vi"
                    ? `Đã cài đặt ${installed.length} automation bảo trì`
                    : `Installed ${installed.length} maintenance automation(s)`,
                metadata: { source: "workflow", kind: "automations.install" },
                delivery: input.delivery,
                resume: false,
              })
              return
            }

            if (parsed.kind === "unknown") {
              return yield* Effect.fail(
                new Error(
                  activeLocale === "vi"
                    ? `Lệnh con không hợp lệ '${parsed.subcommand}'.\n${workflowHelpText(activeLocale)}`
                    : `Unknown workflow subcommand '${parsed.subcommand}'.\n${workflowHelpText(activeLocale)}`,
                ),
              )
            }

            if (parsed.kind === "status") {
              const current = yield* readState(input.sessionID)
              if (!current) {
                return yield* Effect.fail(
                  new Error(
                    activeLocale === "vi"
                      ? "Chưa có quy trình `/workflow` nào trong phiên này."
                      : "No active workflow in this session.",
                  ),
                )
              }
              yield* ctx.session.synthetic({
                sessionID: input.sessionID,
                text: formatWorkflowStatus(current),
                description: `Workflow ${current.kind}: ${current.status}`,
                metadata: { source: "workflow", workflowID: current.id },
                delivery: input.delivery,
                resume: false,
              })
              return
            }

            if (parsed.kind === "approve") {
              const current = yield* readState(input.sessionID)
              if (!current) {
                return yield* Effect.fail(
                  new Error(
                    activeLocale === "vi"
                      ? "Không có quy trình nào đang chờ phê duyệt trong phiên này."
                      : "No workflow is awaiting approval in this session.",
                  ),
                )
              }
              const transition = approveWorkflow(current, now)
              if (!transition.ok) return yield* Effect.fail(new Error(transition.error))
              yield* writeState(input.sessionID, transition.state)
              yield* ctx.session.prompt({
                ...input.prompt,
                sessionID: input.sessionID,
                text: buildApprovePrompt(transition.state, activeLocale),
                metadata: { source: "workflow", workflowID: transition.state.id, stage: "build" },
                delivery: input.delivery,
              })
              return
            }

            if (parsed.kind === "pause") {
              const current = yield* readState(input.sessionID)
              if (!current) {
                return yield* Effect.fail(
                  new Error(
                    activeLocale === "vi"
                      ? "Không có quy trình nào để tạm dừng."
                      : "No workflow to pause in this session.",
                  ),
                )
              }
              const transition = pauseWorkflow(current, now, parsed.reason)
              if (!transition.ok) return yield* Effect.fail(new Error(transition.error))
              yield* writeState(input.sessionID, transition.state)
              yield* ctx.session.synthetic({
                sessionID: input.sessionID,
                text: formatWorkflowStatus(transition.state),
                description: `Workflow paused`,
                metadata: { source: "workflow", workflowID: transition.state.id },
                delivery: input.delivery,
                resume: false,
              })
              return
            }

            if (parsed.kind === "resume") {
              const current = yield* readState(input.sessionID)
              if (!current) {
                return yield* Effect.fail(
                  new Error(
                    activeLocale === "vi"
                      ? "Không có quy trình tạm dừng để tiếp tục."
                      : "No paused workflow to resume in this session.",
                  ),
                )
              }
              const transition = resumeWorkflow(current, now)
              if (!transition.ok) return yield* Effect.fail(new Error(transition.error))
              yield* writeState(input.sessionID, transition.state)
              yield* ctx.session.synthetic({
                sessionID: input.sessionID,
                text: formatWorkflowStatus(transition.state),
                description: `Workflow resumed`,
                metadata: { source: "workflow", workflowID: transition.state.id },
                delivery: input.delivery,
                resume: transition.state.status === "running",
              })
              return
            }

            if (parsed.kind === "abort") {
              setSimplifyGuardActive(input.sessionID, false)
              const current = yield* readState(input.sessionID)
              if (!current) {
                return yield* Effect.fail(
                  new Error(
                    activeLocale === "vi"
                      ? "Không có quy trình nào để hủy."
                      : "No workflow to abort in this session.",
                  ),
                )
              }
              const transition = abortWorkflow(current, now, parsed.reason)
              if (!transition.ok) return yield* Effect.fail(new Error(transition.error))
              yield* writeState(input.sessionID, transition.state)
              yield* ctx.session.synthetic({
                sessionID: input.sessionID,
                text: formatWorkflowStatus(transition.state),
                description: `Workflow aborted`,
                metadata: { source: "workflow", workflowID: transition.state.id },
                delivery: input.delivery,
                resume: false,
              })
              return
            }

            const objective = parsed.kind === "maintain" ? parsed.scope : parsed.objective
            setSimplifyGuardActive(input.sessionID, false)
            const created = createWorkflowState({
              id: crypto.randomUUID(),
              kind: parsed.kind,
              objective,
              approvalMode: state.settings.approvalMode,
              locale: activeLocale,
              now,
            })
            yield* writeState(input.sessionID, created)

            const promptText =
              parsed.kind === "feature"
                ? buildFeaturePrompt(objective, state.settings.approvalMode, activeLocale)
                : parsed.kind === "bugfix"
                  ? buildBugfixPrompt(objective, activeLocale)
                  : parsed.kind === "maintain"
                    ? buildMaintainPrompt(objective, activeLocale)
                    : buildMigratePrompt(objective, state.settings.approvalMode, activeLocale)

            yield* ctx.session.prompt({
              ...input.prompt,
              sessionID: input.sessionID,
              text: promptText,
              metadata: { source: "workflow", workflowID: created.id, kind: created.kind },
              delivery: input.delivery,
            })
          }).pipe(Effect.asVoid),
      })

      registerCliAliasCommands({
        editor,
        ctx,
        getSettings: () => state.settings,
      })
    })
  }),
})
