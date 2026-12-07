import * as vscode from "vscode";

export type CodeVistaLocale = "auto" | "en" | "vi";
export type ResolvedLocale = "en" | "vi";
export type CodeVistaDefaultMode = "sidebar" | "terminal";
export type CodeVistaSidebarViewMode = "native" | "webui";
export type CodeVistaApprovalPolicy = "semi-auto" | "step" | "auto";

export interface CodeVistaConfig {
  binaryPath: string;
  serverUrl: string;
  configPath: string;
  locale: CodeVistaLocale;
  allowedHosts: string[];
  defaultMode: CodeVistaDefaultMode;
  sidebarViewMode?: CodeVistaSidebarViewMode;
  approvalPolicy?: CodeVistaApprovalPolicy;
  enableCodeLens?: boolean;
  enableInlineDiagnosticsActions?: boolean;
  autoConfigureEnvironment?: boolean;
  autoInstallCliShim?: boolean;
}

const VALID_LOCALES = new Set<CodeVistaLocale>(["auto", "en", "vi"]);
const VALID_MODES = new Set<CodeVistaDefaultMode>(["sidebar", "terminal"]);
const VALID_VIEW_MODES = new Set<CodeVistaSidebarViewMode>(["native", "webui"]);
const VALID_APPROVAL_POLICIES = new Set<CodeVistaApprovalPolicy>(["semi-auto", "step", "auto"]);

export function getConfig(): CodeVistaConfig {
  const section = vscode.workspace.getConfiguration("codevista");
  const rawLocale = section.get<string>("locale", "auto");
  const rawMode = section.get<string>("defaultMode", "sidebar");
  const rawViewMode = section.get<string>("sidebarViewMode", "native");
  const rawPolicy = section.get<string>("approvalPolicy", "semi-auto");
  const rawHosts = section.get<unknown>("allowedHosts", []);

  const locale: CodeVistaLocale = VALID_LOCALES.has(rawLocale as CodeVistaLocale)
    ? (rawLocale as CodeVistaLocale)
    : "auto";
  const defaultMode: CodeVistaDefaultMode = VALID_MODES.has(rawMode as CodeVistaDefaultMode)
    ? (rawMode as CodeVistaDefaultMode)
    : "sidebar";
  const sidebarViewMode: CodeVistaSidebarViewMode = VALID_VIEW_MODES.has(rawViewMode as CodeVistaSidebarViewMode)
    ? (rawViewMode as CodeVistaSidebarViewMode)
    : "native";
  const approvalPolicy: CodeVistaApprovalPolicy = VALID_APPROVAL_POLICIES.has(rawPolicy as CodeVistaApprovalPolicy)
    ? (rawPolicy as CodeVistaApprovalPolicy)
    : "semi-auto";
  const allowedHosts = Array.isArray(rawHosts)
    ? rawHosts.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];

  return {
    binaryPath: section.get<string>("binaryPath", "").trim(),
    serverUrl: section.get<string>("serverUrl", "").trim(),
    configPath: section.get<string>("configPath", "").trim(),
    locale,
    allowedHosts,
    defaultMode,
    sidebarViewMode,
    approvalPolicy,
    enableCodeLens: section.get<boolean>("enableCodeLens", true),
    enableInlineDiagnosticsActions: section.get<boolean>("enableInlineDiagnosticsActions", true),
    autoConfigureEnvironment: section.get<boolean>("autoConfigureEnvironment", true),
    autoInstallCliShim: section.get<boolean>("autoInstallCliShim", true),
  };
}

export function resolveLocale(configured: CodeVistaLocale, uiLanguage = vscode.env.language): ResolvedLocale {
  if (configured === "en" || configured === "vi") {
    return configured;
  }
  return uiLanguage.toLowerCase().startsWith("vi") ? "vi" : "en";
}
