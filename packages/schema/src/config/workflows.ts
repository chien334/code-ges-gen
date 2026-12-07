export * as ConfigWorkflows from "./workflows.js"

import { Schema } from "effect"
import { optional } from "../schema.js"

export class Info extends Schema.Class<Info>("Config.Workflows")({
  profile: Schema.Literals(["full", "compact", "off"]).pipe(optional).annotate({
    description:
      "Built-in agent-skills profile: full (all 26 auto-routed), compact (10 core SDLC auto-routed, 16 manual), or off. Defaults to full.",
  }),
  approvalMode: Schema.Literals(["semi-auto", "step", "auto"]).pipe(optional).annotate({
    description: "Approval mode for built-in workflow gates (default: semi-auto)",
  }),
  secretScan: Schema.Boolean.pipe(optional).annotate({
    description: "Block git commit when staged secrets are detected (default: true)",
  }),
  simplifyIgnore: Schema.Boolean.pipe(optional).annotate({
    description: "Enforce .simplifyignore during code simplification (default: true)",
  }),
  sddCache: Schema.Boolean.pipe(optional).annotate({
    description: "Enable offline local docs cache under .codevista/sdd-cache (default: true)",
  }),
  outputLocale: Schema.Literals(["auto", "en", "vi"]).pipe(optional).annotate({
    description: "Output locale for built-in workflow prompts and reports; auto follows CLI/TUI/Web locale",
  }),
  disabledSkills: Schema.String.pipe(Schema.Array, optional).annotate({
    description: "Built-in workflow skill IDs to disable",
  }),
  disabledAgents: Schema.String.pipe(Schema.Array, optional).annotate({
    description: "Built-in workflow agent IDs to disable",
  }),
}) {}
