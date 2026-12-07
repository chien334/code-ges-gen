import { Schema } from "effect"
import type { WorkflowApprovalMode } from "./profiles.js"

export const WorkflowKind = Schema.Literals(["feature", "bugfix", "maintain", "migrate"])
export type WorkflowKind = typeof WorkflowKind.Type

export const WorkflowStage = Schema.Literals([
  "spec",
  "planning",
  "approval",
  "build",
  "gate",
  "review",
  "ship",
  "debug",
  "test",
  "audit",
  "migrate",
])
export type WorkflowStage = typeof WorkflowStage.Type

export const WorkflowStatus = Schema.Literals([
  "awaiting_approval",
  "running",
  "paused",
  "completed",
  "aborted",
  "failed",
])
export type WorkflowStatus = typeof WorkflowStatus.Type

export const WorkflowLocale = Schema.Literals(["en", "vi"])
export type WorkflowLocale = typeof WorkflowLocale.Type

export const WorkflowState = Schema.Struct({
  id: Schema.String,
  kind: WorkflowKind,
  objective: Schema.String,
  approvalMode: Schema.Literals(["semi-auto", "step", "auto"]),
  locale: WorkflowLocale,
  stages: Schema.Array(WorkflowStage),
  stageIndex: Schema.Int,
  status: WorkflowStatus,
  readOnly: Schema.Boolean,
  sourceSpec: Schema.optionalKey(Schema.String),
  planPath: Schema.optionalKey(Schema.String),
  note: Schema.optionalKey(Schema.String),
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
})
export type WorkflowState = typeof WorkflowState.Type

export const WORKFLOW_KEY_PREFIX = "workflow:"

export const decodeWorkflowState = Schema.decodeUnknownOption(WorkflowState)

export const WORKFLOW_PIPELINES: Readonly<Record<WorkflowKind, readonly WorkflowStage[]>> = {
  feature: ["spec", "planning", "approval", "build", "gate", "review", "ship"],
  bugfix: ["debug", "test", "build", "gate", "review"],
  maintain: ["audit", "review"],
  migrate: ["spec", "planning", "approval", "migrate", "gate", "review"],
}

export type TransitionResult =
  | { readonly ok: true; readonly state: WorkflowState }
  | { readonly ok: false; readonly error: string }

export function workflowStorageKey(sessionID: string): string {
  return `${WORKFLOW_KEY_PREFIX}${sessionID}`
}

export function createWorkflowState(input: {
  readonly id: string
  readonly kind: WorkflowKind
  readonly objective: string
  readonly approvalMode: WorkflowApprovalMode
  readonly locale: WorkflowLocale
  readonly now: number
  readonly sourceSpec?: string
  readonly planPath?: string
  readonly note?: string
}): WorkflowState {
  const stages = [...WORKFLOW_PIPELINES[input.kind]]
  const readOnly = input.kind === "maintain"
  const requiresInitialApproval =
    (input.kind === "feature" || input.kind === "migrate") && input.approvalMode !== "auto"
  const status: WorkflowStatus = requiresInitialApproval ? "awaiting_approval" : "running"
  return {
    id: input.id,
    kind: input.kind,
    objective: input.objective,
    approvalMode: input.approvalMode,
    locale: input.locale,
    stages,
    stageIndex: 0,
    status,
    readOnly,
    ...(input.sourceSpec === undefined ? {} : { sourceSpec: input.sourceSpec }),
    ...(input.planPath === undefined ? {} : { planPath: input.planPath }),
    ...(input.note === undefined ? {} : { note: input.note }),
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function approveWorkflow(state: WorkflowState, now: number): TransitionResult {
  if (state.status !== "awaiting_approval") {
    return {
      ok: false,
      error:
        state.locale === "vi"
          ? `Quy trình hiện ở trạng thái '${state.status}', không phải đang chờ phê duyệt.`
          : `Cannot approve workflow in status '${state.status}'; expected 'awaiting_approval'.`,
    }
  }
  const approvalIdx = state.stages.indexOf("approval")
  const nextIndex =
    approvalIdx !== -1
      ? Math.min(approvalIdx + 1, state.stages.length - 1)
      : Math.min(state.stageIndex + 1, state.stages.length - 1)
  return {
    ok: true,
    state: {
      ...state,
      stageIndex: nextIndex,
      status: "running",
      note: state.locale === "vi" ? "Đã phê duyệt bởi người dùng" : "Approved by user",
      updatedAt: now,
    },
  }
}

export function pauseWorkflow(state: WorkflowState, now: number, reason?: string): TransitionResult {
  if (state.status !== "running" && state.status !== "awaiting_approval") {
    return {
      ok: false,
      error:
        state.locale === "vi"
          ? `Không thể tạm dừng quy trình ở trạng thái '${state.status}'.`
          : `Cannot pause workflow in status '${state.status}'.`,
    }
  }
  const note = reason?.trim() || (state.locale === "vi" ? "Tạm dừng bởi người dùng" : "Paused by user")
  return {
    ok: true,
    state: {
      ...state,
      status: "paused",
      note,
      updatedAt: now,
    },
  }
}

export function resumeWorkflow(state: WorkflowState, now: number): TransitionResult {
  if (state.status !== "paused") {
    return {
      ok: false,
      error:
        state.locale === "vi"
          ? `Không có quy trình tạm dừng để tiếp tục (trạng thái hiện tại: '${state.status}').`
          : `Cannot resume workflow in status '${state.status}'; expected 'paused'.`,
    }
  }
  const currentStage = state.stages[state.stageIndex]
  const nextStatus: WorkflowStatus =
    currentStage === "approval" && state.approvalMode !== "auto" ? "awaiting_approval" : "running"
  return {
    ok: true,
    state: {
      ...state,
      status: nextStatus,
      note: state.locale === "vi" ? "Đã tiếp tục bởi người dùng" : "Resumed by user",
      updatedAt: now,
    },
  }
}

export function abortWorkflow(state: WorkflowState, now: number, reason?: string): TransitionResult {
  if (state.status === "completed" || state.status === "aborted" || state.status === "failed") {
    return {
      ok: false,
      error:
        state.locale === "vi"
          ? `Quy trình đã kết thúc ở trạng thái '${state.status}'.`
          : `Workflow already finished in status '${state.status}'.`,
    }
  }
  const note = reason?.trim() || (state.locale === "vi" ? "Đã hủy bởi người dùng" : "Aborted by user")
  return {
    ok: true,
    state: {
      ...state,
      status: "aborted",
      note,
      updatedAt: now,
    },
  }
}

export function advanceWorkflow(state: WorkflowState, now: number): TransitionResult {
  if (state.status !== "running") {
    return {
      ok: false,
      error:
        state.locale === "vi"
          ? `Không thể chuyển bước khi quy trình đang ở trạng thái '${state.status}'.`
          : `Cannot advance workflow in status '${state.status}'; expected 'running'.`,
    }
  }
  const nextIndex = state.stageIndex + 1
  if (nextIndex >= state.stages.length) {
    return {
      ok: true,
      state: {
        ...state,
        status: "completed",
        updatedAt: now,
      },
    }
  }
  const nextStage = state.stages[nextIndex]
  const nextStatus: WorkflowStatus =
    nextStage === "approval" && state.approvalMode !== "auto" ? "awaiting_approval" : "running"
  return {
    ok: true,
    state: {
      ...state,
      stageIndex: nextIndex,
      status: nextStatus,
      updatedAt: now,
    },
  }
}

export function formatWorkflowStatus(state: WorkflowState): string {
  const stage = state.stages[state.stageIndex] ?? state.stages[state.stages.length - 1] ?? "unknown"
  const progress = `${Math.min(state.stageIndex + 1, state.stages.length)}/${state.stages.length}`
  if (state.locale === "vi") {
    return [
      `Quy trình [${state.kind}] (${state.id})`,
      `- Trạng thái: ${state.status}`,
      `- Bước hiện tại: ${stage} (${progress})`,
      `- Chế độ duyệt: ${state.approvalMode}${state.readOnly ? " · Chỉ đọc (không sửa tệp)" : ""}`,
      `- Mục tiêu: ${state.objective}`,
      ...(state.sourceSpec ? [`- Đặc tả nguồn: ${state.sourceSpec}`] : []),
      ...(state.planPath ? [`- Kế hoạch: ${state.planPath}`] : []),
      ...(state.note ? [`- Ghi chú: ${state.note}`] : []),
    ].join("\n")
  }
  return [
    `Workflow [${state.kind}] (${state.id})`,
    `- Status: ${state.status}`,
    `- Stage: ${stage} (${progress})`,
    `- Approval mode: ${state.approvalMode}${state.readOnly ? " · Read-only (no edits)" : ""}`,
    `- Objective: ${state.objective}`,
    ...(state.sourceSpec ? [`- Source spec: ${state.sourceSpec}`] : []),
    ...(state.planPath ? [`- Plan: ${state.planPath}`] : []),
    ...(state.note ? [`- Note: ${state.note}`] : []),
  ].join("\n")
}
