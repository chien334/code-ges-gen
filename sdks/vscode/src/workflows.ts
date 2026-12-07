export type WorkflowCategory = "pipeline" | "define" | "build" | "review" | "ship";

export interface WorkflowQuickItem {
  readonly id: string;
  readonly command: string;
  readonly labelKey: string;
  readonly descriptionKey: string;
  readonly category: WorkflowCategory;
  readonly needsInput: boolean;
  readonly inputPromptKey?: string;
  readonly inputPlaceholderKey?: string;
}

export const WORKFLOW_QUICK_ITEMS: readonly WorkflowQuickItem[] = [
  // Auto Pipelines
  {
    id: "workflow-feature",
    command: "/workflow feature",
    labelKey: "Workflow: Feature Pipeline",
    descriptionKey: "Run the end-to-end feature pipeline (spec -> plan -> build -> test -> review -> ship).",
    category: "pipeline",
    needsInput: true,
    inputPromptKey: "Describe the feature to build",
    inputPlaceholderKey: "e.g., Add bilingual export for audit reports",
  },
  {
    id: "workflow-bugfix",
    command: "/workflow bugfix",
    labelKey: "Workflow: Bugfix Pipeline",
    descriptionKey: "Run the root-cause debugging, regression test, fix, and review pipeline.",
    category: "pipeline",
    needsInput: true,
    inputPromptKey: "Describe the bug to investigate and fix",
    inputPlaceholderKey: "e.g., Fix timeout when reconnecting local server",
  },
  {
    id: "workflow-maintain",
    command: "/workflow maintain",
    labelKey: "Workflow: Maintenance Pipeline",
    descriptionKey: "Run code hygiene, security audit, test coverage, and simplification checks.",
    category: "pipeline",
    needsInput: false,
  },
  {
    id: "workflow-migrate",
    command: "/workflow migrate",
    labelKey: "Workflow: Migration Pipeline",
    descriptionKey: "Plan, verify, and execute a staged codebase or dependency migration.",
    category: "pipeline",
    needsInput: true,
    inputPromptKey: "Describe the migration target or scope",
    inputPlaceholderKey: "e.g., Migrate legacy REST endpoints to typed schemas",
  },
  {
    id: "workflow-approve",
    command: "/workflow approve",
    labelKey: "Workflow: Approve Gate",
    descriptionKey: "Approve the current semi-auto workflow checkpoint to continue.",
    category: "pipeline",
    needsInput: false,
  },
  {
    id: "workflow-status",
    command: "/workflow status",
    labelKey: "Workflow: Status",
    descriptionKey: "Show the active workflow stage, progress, and pending approvals.",
    category: "pipeline",
    needsInput: false,
  },
  {
    id: "workflow-automations-list",
    command: "/workflow automations list",
    labelKey: "Workflow: List Automations",
    descriptionKey: "List opt-in read-only maintenance cron presets and their status.",
    category: "pipeline",
    needsInput: false,
  },
  // SDLC Slash Commands — Define
  {
    id: "cmd-spec",
    command: "/spec",
    labelKey: "SDLC: Write Specification",
    descriptionKey: "Create or refine a structured specification before coding.",
    category: "define",
    needsInput: true,
    inputPromptKey: "What feature or change should be specified?",
    inputPlaceholderKey: "e.g., Role-based access control for admin routes",
  },
  {
    id: "cmd-planning",
    command: "/planning",
    labelKey: "SDLC: Task Planning",
    descriptionKey: "Break a specification into ordered, testable implementation tasks.",
    category: "define",
    needsInput: false,
  },
  {
    id: "cmd-constraints",
    command: "/constraints",
    labelKey: "SDLC: Project Constraints",
    descriptionKey: "Inspect or update CONSTRAINTS.md guardrails for the workspace.",
    category: "define",
    needsInput: false,
  },
  // SDLC Slash Commands — Build
  {
    id: "cmd-build",
    command: "/build",
    labelKey: "SDLC: Incremental Build",
    descriptionKey: "Implement the next planned task incrementally with verification.",
    category: "build",
    needsInput: false,
  },
  {
    id: "cmd-build-auto",
    command: "/build auto",
    labelKey: "SDLC: Autonomous Build",
    descriptionKey: "Execute planned implementation tasks automatically with continuous checks.",
    category: "build",
    needsInput: false,
  },
  {
    id: "cmd-test",
    command: "/test",
    labelKey: "SDLC: Test Suite",
    descriptionKey: "Write or run unit and integration tests using TDD discipline.",
    category: "build",
    needsInput: false,
  },
  // SDLC Slash Commands — Review
  {
    id: "cmd-review",
    command: "/review",
    labelKey: "SDLC: Code & Security Review",
    descriptionKey: "Run multi-axis code quality and security review on current changes.",
    category: "review",
    needsInput: false,
  },
  {
    id: "cmd-code-simplify",
    command: "/code-simplify",
    labelKey: "SDLC: Simplify Code",
    descriptionKey: "Refactor recent changes for clarity without altering behavior.",
    category: "review",
    needsInput: false,
  },
  {
    id: "cmd-a11y",
    command: "/a11y",
    labelKey: "SDLC: Accessibility Audit",
    descriptionKey: "Audit UI components for WCAG accessibility compliance.",
    category: "review",
    needsInput: false,
  },
  {
    id: "cmd-webperf",
    command: "/webperf",
    labelKey: "SDLC: Web Performance Audit",
    descriptionKey: "Audit frontend rendering, bundle size, and Core Web Vitals.",
    category: "review",
    needsInput: false,
  },
  // SDLC Slash Commands — Ship
  {
    id: "cmd-ship",
    command: "/ship",
    labelKey: "SDLC: Ship & Release Checklist",
    descriptionKey: "Run pre-release gates, verification checks, and launch readiness steps.",
    category: "ship",
    needsInput: false,
  },
] as const;

export function formatWorkflowCommand(command: string, input?: string): string {
  const trimmedCommand = command.trim();
  const trimmedInput = input?.trim();
  if (!trimmedInput) {
    return trimmedCommand;
  }
  return `${trimmedCommand} ${trimmedInput}`;
}
