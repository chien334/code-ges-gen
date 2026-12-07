import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { t, type CliMessageKey } from "../../i18n"
import { WORKFLOW_AGENTS } from "../../../../core/src/plugin/workflow/generated-agents"
import { WORKFLOW_COMMANDS } from "../../../../core/src/plugin/workflow/generated-commands"

export interface WorkflowPipelinePreset {
  readonly id: "feature" | "bugfix" | "maintain" | "migrate"
  readonly approvalMode: "semi-auto"
  readonly readOnly: boolean
  readonly steps: readonly string[]
  readonly summaryKey: CliMessageKey
}

export interface WorkflowCronPreset {
  readonly id:
    | "weekly-security-audit"
    | "weekly-code-hygiene"
    | "weekly-test-coverage"
    | "monthly-deprecation-check"
  readonly schedule: string
  readonly readOnly: true
  readonly enabledByDefault: false
  readonly command: string
  readonly summaryKey: CliMessageKey
}

export interface WorkflowPresetsReport {
  readonly pipelines: readonly {
    readonly id: string
    readonly approvalMode: "semi-auto"
    readonly readOnly: boolean
    readonly steps: readonly string[]
    readonly summary: string
  }[]
  readonly commands: readonly {
    readonly name: string
    readonly description: string
  }[]
  readonly agents: readonly {
    readonly id: string
    readonly name: string
    readonly description: string
  }[]
  readonly cronPresets: readonly {
    readonly id: string
    readonly schedule: string
    readonly readOnly: true
    readonly enabledByDefault: false
    readonly command: string
    readonly summary: string
  }[]
  readonly configSnippet: {
    readonly workflows: {
      readonly profile: "full"
      readonly approvalMode: "semi-auto"
      readonly secretScan: true
      readonly simplifyIgnore: true
      readonly sddCache: true
      readonly outputLocale: "auto"
    }
  }
}

const PIPELINES: readonly WorkflowPipelinePreset[] = [
  {
    id: "feature",
    approvalMode: "semi-auto",
    readOnly: false,
    steps: ["spec", "planning", "test", "build", "review", "gate"],
    summaryKey: "cli.workflow.pipeline.feature",
  },
  {
    id: "bugfix",
    approvalMode: "semi-auto",
    readOnly: false,
    steps: ["test", "build", "review", "gate"],
    summaryKey: "cli.workflow.pipeline.bugfix",
  },
  {
    id: "maintain",
    approvalMode: "semi-auto",
    readOnly: true,
    steps: ["review", "a11y", "webperf", "gate"],
    summaryKey: "cli.workflow.pipeline.maintain",
  },
  {
    id: "migrate",
    approvalMode: "semi-auto",
    readOnly: false,
    steps: ["planning", "test", "build", "review", "gate"],
    summaryKey: "cli.workflow.pipeline.migrate",
  },
]

const CRON_PRESETS: readonly WorkflowCronPreset[] = [
  {
    id: "weekly-security-audit",
    schedule: "0 9 * * 1",
    readOnly: true,
    enabledByDefault: false,
    command: "/review",
    summaryKey: "cli.workflow.cron.weeklySecurityAudit",
  },
  {
    id: "weekly-code-hygiene",
    schedule: "0 10 * * 1",
    readOnly: true,
    enabledByDefault: false,
    command: "/code-simplify",
    summaryKey: "cli.workflow.cron.weeklyCodeHygiene",
  },
  {
    id: "weekly-test-coverage",
    schedule: "0 11 * * 1",
    readOnly: true,
    enabledByDefault: false,
    command: "/test",
    summaryKey: "cli.workflow.cron.weeklyTestCoverage",
  },
  {
    id: "monthly-deprecation-check",
    schedule: "0 9 1 * *",
    readOnly: true,
    enabledByDefault: false,
    command: "/constraints check",
    summaryKey: "cli.workflow.cron.monthlyDeprecationCheck",
  },
]

export function buildWorkflowPresetsReport(): WorkflowPresetsReport {
  return {
    pipelines: PIPELINES.map((item) => ({
      id: item.id,
      approvalMode: item.approvalMode,
      readOnly: item.readOnly,
      steps: item.steps,
      summary: t(item.summaryKey),
    })),
    commands: WORKFLOW_COMMANDS.map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
    })),
    agents: WORKFLOW_AGENTS.map((agent) => ({
      id: agent.id,
      name: agent.name,
      description: agent.description,
    })),
    cronPresets: CRON_PRESETS.map((cron) => ({
      id: cron.id,
      schedule: cron.schedule,
      readOnly: cron.readOnly,
      enabledByDefault: cron.enabledByDefault,
      command: cron.command,
      summary: t(cron.summaryKey),
    })),
    configSnippet: {
      workflows: {
        profile: "full",
        approvalMode: "semi-auto",
        secretScan: true,
        simplifyIgnore: true,
        sddCache: true,
        outputLocale: "auto",
      },
    },
  }
}

function formatPresetsText(report: WorkflowPresetsReport): string {
  const pipelineLines = report.pipelines.map((item) => {
    const modeTag = item.readOnly
      ? t("cli.workflow.presets.pipelineTag.readOnly")
      : t("cli.workflow.presets.pipelineTag.readWrite")
    return `- ${item.id} [${modeTag}]: ${item.summary}`
  })
  const commandLines = report.commands.map((cmd) => `- /${cmd.name} — ${cmd.description}`)
  const agentLines = report.agents.map((agent) => `- @${agent.id} — ${agent.description}`)
  const cronLines = report.cronPresets.map(
    (cron) => `- ${cron.id} (${t("cli.workflow.presets.cronSchedule", { schedule: cron.schedule })}) — ${cron.summary}`,
  )

  return [
    t("cli.workflow.presets.title"),
    "",
    t("cli.workflow.presets.pipelines", { count: report.pipelines.length }),
    ...pipelineLines,
    "",
    t("cli.workflow.presets.commands", { count: report.commands.length }),
    ...commandLines,
    "",
    t("cli.workflow.presets.agents", { count: report.agents.length }),
    ...agentLines,
    "",
    t("cli.workflow.presets.cron", { count: report.cronPresets.length }),
    ...cronLines,
    "",
    t("cli.workflow.presets.configSnippet"),
    JSON.stringify(report.configSnippet, null, 2),
  ].join(EOL)
}

export default Runtime.handler(
  Commands.commands.workflow.commands.presets,
  Effect.fn("cli.workflow.presets")(function* (input: Runtime.Input<typeof Commands.commands.workflow.commands.presets>) {
    const report = buildWorkflowPresetsReport()
    if (input.json) {
      process.stdout.write(JSON.stringify(report, null, 2) + EOL)
      return
    }
    process.stdout.write(formatPresetsText(report) + EOL)
  }),
)
