# Built-in Agent Skills & SDLC Workflows

[English](workflows.md) | [Tiếng Việt](workflows.vi.md)

CodeVista ships with **26 built-in engineering skills**, **5 specialist subagents**, **10 SDLC slash commands**, **semi-automated `/workflow` pipelines**, and **offline TypeScript quality gates** — bundled 100% locally for air-gapped and private-network environments.

> **Upstream Attribution:** Built-in engineering skills and SDLC workflow methodology are derived from [`addyosmani/agent-skills`](https://github.com/addyosmani/agent-skills) **`v0.6.19`** (MIT License), bundled 100% offline with zero runtime network downloads.

---

## 1. Built-in Skills Catalog (26 Skills)

Skills are grouped by SDLC phase. Skills marked **Compact** (`★`) are active when `workflows.profile` is set to `"compact"` (10 core skills); all 26 are active under `"full"`.

| Phase | Skill ID | Compact | Purpose |
| --- | --- | :---: | --- |
| **Meta** | `using-agent-skills` | ★ | Routes incoming requests to the matching lifecycle skill and shared operating rules. |
| **Define** | `idea-refine` | | Divergent/convergent exploration to turn rough ideas into concrete proposals. |
| **Define** | `spec-driven-development` | ★ | Writes structured specifications and acceptance criteria before coding. |
| **Define** | `source-driven-development` | | Grounds implementation decisions in local documentation, schemas, and `.codevista/sdd-cache/`. |
| **Define** | `doubt-driven-development` | | Applies adversarial review to high-stakes or irreversible technical decisions. |
| **Plan** | `planning-and-task-breakdown` | ★ | Decomposes specifications into ordered, verifiable tasks. |
| **Plan** | `api-and-interface-design` | | Designs stable public APIs, type contracts, and module boundaries. |
| **Build** | `context-engineering` | | Structures workspace context, `CONSTRAINTS.md`, and local caches for reliable execution. |
| **Build** | `incremental-implementation` | ★ | Delivers multi-file changes in small, verified increments. |
| **Build** | `test-driven-development` | ★ | Enforces Red-Green-Refactor test-first discipline and regression proofs. |
| **Build** | `debugging-and-error-recovery` | ★ | Systematic root-cause debugging instead of trial-and-error patching. |
| **Build** | `frontend-ui-engineering` | | Production-quality, accessible, responsive component and state engineering. |
| **Build** | `frontend-design` | | Intentional visual direction, typography, and layout systems. |
| **Build** | `database-and-migrations` | | Safe schema evolution and expand/contract migration workflows. |
| **Verify & Review** | `code-review-and-quality` | ★ | Multi-axis review covering correctness, maintainability, and risk before merge. |
| **Verify & Review** | `code-simplification` | ★ | Refactors working code for clarity without changing behavior. |
| **Verify & Review** | `security-and-hardening` | ★ | OWASP hardening, input validation, auth/session checks, and secret hygiene. |
| **Verify & Review** | `performance-optimization` | | Profiles and optimizes frontend, backend, database queries, and Core Web Vitals. |
| **Verify & Review** | `accessibility-auditing` | | Automated and manual WCAG accessibility auditing. |
| **Verify & Review** | `browser-testing-with-devtools` | | Runtime UI verification and local browser diagnostics. |
| **Ship & Maintain** | `git-workflow-and-versioning` | ★ | Branching hygiene, atomic commits, semantic versioning, and changelogs. |
| **Ship & Maintain** | `ci-cd-and-automation` | | Shift-left CI quality gates, test runners, and deployment pipelines. |
| **Ship & Maintain** | `documentation-and-adrs` | | Architectural Decision Records (ADRs) and maintainable technical docs. |
| **Ship & Maintain** | `observability-and-instrumentation` | | Structured logging, metrics, tracing, and actionable alerting. |
| **Ship & Maintain** | `shipping-and-launch` | | Pre-launch checklists, staged rollouts, and rollback plans. |
| **Ship & Maintain** | `deprecation-and-migration` | | Safe retirement of legacy APIs, code, and dependencies. |

---

## 2. Specialist Subagents & Agent Pairing

CodeVista pairs **5 specialist subagents** with the 4 core agents (`build`, `plan`, `general`, `explore`):

| Specialist Subagent | Primary Focus | Pairs With |
| --- | --- | --- |
| `code-reviewer` | Multi-axis diff review, maintainability, edge cases, and PR readiness | `build`, `plan` |
| `security-auditor` | OWASP threat checks, secret scanning, input validation, and auth boundaries | `build`, `explore` |
| `test-engineer` | TDD test suites, edge-case coverage, regression tests, and flake elimination | `build`, `general` |
| `accessibility-auditor` | WCAG compliance, keyboard navigation, ARIA semantics, and contrast checks | `build`, `explore` |
| `web-performance-auditor` | Bundle impact, rendering bottlenecks, lazy loading, and Core Web Vitals | `build`, `explore` |

**How pairing works:**
- **`plan`** coordinates `explore` and `security-auditor` / `code-reviewer` during specification and task breakdown before writing code.
- **`build`** implements tasks incrementally and delegates verification to `test-engineer`, `code-reviewer`, `security-auditor`, `accessibility-auditor`, and `web-performance-auditor`.
- **`general`** handles cross-cutting research, documentation, and maintenance tasks alongside any specialist.
- **`explore`** performs fast read-only codebase discovery to feed grounded context into specialist audits.

---

## 3. SDLC Slash Commands & `/workflow` Pipelines

### SDLC Slash Commands

| Command | Phase | Description |
| --- | --- | --- |
| `/spec [description]` | Define | Draft or refine a structured specification before implementation. |
| `/planning` | Plan | Break the active specification into ordered, testable tasks. |
| `/constraints` | Define / Plan | Inspect or update workspace guardrails in `CONSTRAINTS.md`. |
| `/build` | Build | Implement the next planned task incrementally with verification. |
| `/build auto` | Build | Execute planned tasks automatically with continuous verification gates. |
| `/test` | Build / Verify | Write or run unit and integration tests using TDD discipline. |
| `/review` | Review | Run multi-axis code quality and security review on current changes. |
| `/code-simplify` | Review | Simplify recent changes for readability without altering behavior. |
| `/a11y` | Review | Run an accessibility audit against UI components and templates. |
| `/webperf` | Review | Run a web performance and rendering audit. |
| `/ship` | Ship | Execute pre-release gates, verification checks, and launch readiness steps. |

### Semi-Auto `/workflow` Pipelines

Orchestrate full multi-stage pipelines with checkpoint approvals:

- `/workflow feature <description>` — End-to-end feature delivery (`spec` → `planning` → `build` → `test` → `review` → `ship`).
- `/workflow bugfix <description>` — Root-cause debugging → regression test → minimal fix → review.
- `/workflow maintain` — Read-only hygiene pass: security audit, code simplification candidates, and test coverage gaps.
- `/workflow migrate <scope>` — Staged migration planning, verification, and controlled rollout.
- `/workflow approve` — Approve the active checkpoint in `semi-auto` or `step` mode to advance to the next stage.
- `/workflow status` — Display the current pipeline stage, completed checks, and pending approvals.
- `/workflow pause` — Pause an active workflow cleanly at the next safe boundary.
- `/workflow resume` — Resume a paused workflow from its saved checkpoint.
- `/workflow abort` — Cancel the active workflow without applying unapproved stages.

---

## 4. Configuration (`codevista.json`)

Configure workflow profiles, approval checkpoints, quality gates, and localization under the `workflows` key in `codevista.json` (or `codevista.jsonc`):

```jsonc
{
  "workflows": {
    "profile": "full",            // "full" (26 skills) | "compact" (10 core skills) | "off"
    "approvalMode": "semi-auto",  // "semi-auto" | "step" | "auto"
    "secretScan": true,           // Enable built-in offline secret scanner gate
    "simplifyIgnore": ".simplifyignore",
    "sddCache": ".codevista/sdd-cache",
    "outputLocale": "en",         // "en" | "vi"
    "disabledSkills": [],         // Optional list of skill IDs to disable
    "disabledAgents": []          // Optional list of specialist subagents to disable
  }
}
```

- **`profile`:** Use `"compact"` for smaller local context windows (loads the 10 core skills), `"full"` for all 26 skills, or `"off"` to disable built-in workflow skills.
- **`approvalMode`:** `"semi-auto"` pauses at major phase gates (spec/plan/ship), `"step"` pauses after every stage, and `"auto"` runs without manual checkpoint stops.
- **`disabledSkills` / `disabledAgents`:** Fine-grained opt-out per repository without switching off the entire profile.

---

## 5. Offline Quality Gates & Workspace Files

CodeVista includes **pure-TypeScript offline quality gates** with zero external service calls:

```bash
# Run all enabled offline gates locally
codevista gate --secrets --semgrep --axe
```

- **`--secrets`:** Scans staged or workspace files for hardcoded tokens, private keys, and credentials. Suppress verified false positives on a specific line with `# codevista-secret-allow` (or `// codevista-secret-allow`).
- **`--semgrep`:** Runs local static-analysis security and anti-pattern rules when local Semgrep rules/binaries are installed (offline, no rule downloads).
- **`--axe`:** Runs local WCAG accessibility checks against built HTML/UI fixtures.
- **`CONSTRAINTS.md`:** Repository-level architectural and operational guardrails respected by `/constraints`, `/spec`, `/build`, and `/review`.
- **`.simplifyignore`:** Glob patterns (gitignore syntax) excluded from `/code-simplify` and maintenance hygiene passes (for example, generated code or vendored files).
- **`.codevista/sdd-cache/`:** Local offline cache for specifications, architecture references, and verified local documentation snapshots used by `source-driven-development`.

---

## 6. Opt-in Maintenance Automations (Read-Only Cron Presets)

Maintenance presets are **disabled by default** and strictly **read-only** (they generate reports and findings without mutating source files or pushing commits):

| Preset ID | Schedule | Scope |
| --- | --- | --- |
| `weekly-security-audit` | Weekly | Runs `security-auditor` and secret/static checks across the workspace. |
| `weekly-code-hygiene` | Weekly | Identifies complexity hotspots and simplification candidates (respects `.simplifyignore`). |
| `weekly-test-coverage` | Weekly | Audits untested modules and flaky or missing regression tests. |
| `monthly-deprecation-check` | Monthly | Flags deprecated internal APIs, unused exports, and pending migrations. |

Inspect available presets from the TUI (`/workflow automations list`) or CLI (`codevista workflow presets`).

---

## 7. CLI Subcommands & VS Code Integration

### CLI Subcommands

```bash
codevista skills list              # List built-in skills and active profile status
codevista gate --secrets           # Run offline quality gates (supports --secrets, --semgrep, --axe)
codevista workflow presets         # List opt-in maintenance cron presets
```

### VS Code Extension

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run **`CodeVista: Run Workflow...`** (`codevista.runWorkflow`), or click the **Run Workflow** (`▶`) button in the CodeVista sidebar title bar.

- Pick any of the **18 built-in workflow pipelines and SDLC commands** from the localized QuickPick menu (English or Vietnamese).
- Commands that accept a task description (`/workflow feature`, `/workflow bugfix`, `/workflow migrate`, `/spec`) prompt for a short description and dispatch the formatted slash command directly to your active CodeVista terminal (opening one automatically if needed).

---

## 8. Local-Only & Air-Gap Operation

CodeVista workflows are designed for air-gapped and restricted enterprise networks:

- **No `webfetch` or `websearch`:** Built-in skills and subagents never reach out to public internet search or fetch URLs.
- **Local context first:** `source-driven-development` and specialist audits read local repository docs, `CONSTRAINTS.md`, `.codevista/sdd-cache/`, and any explicitly allowlisted internal MCP servers (`network.allowedHosts` / `CODEVISTA_ALLOWED_HOSTS`).
- **100% bundled assets:** All 26 skills, 5 specialist agent prompts, slash command definitions, and TypeScript secret/gate rules ship inside the offline binary and VSIX package.
