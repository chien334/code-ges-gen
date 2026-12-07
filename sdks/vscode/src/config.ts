import * as vscode from "vscode";

export type CodeVistaLocale = "auto" | "en" | "vi";
export type ResolvedLocale = "en" | "vi";
export type CodeVistaDefaultMode = "sidebar" | "terminal";

export interface CodeVistaConfig {
  binaryPath: string;
  serverUrl: string;
  configPath: string;
  locale: CodeVistaLocale;
  allowedHosts: string[];
  defaultMode: CodeVistaDefaultMode;
}

const VALID_LOCALES = new Set<CodeVistaLocale>(["auto", "en", "vi"]);
const VALID_MODES = new Set<CodeVistaDefaultMode>(["sidebar", "terminal"]);

export function getConfig(): CodeVistaConfig {
  const section = vscode.workspace.getConfiguration("codevista");
  const rawLocale = section.get<string>("locale", "auto");
  const rawMode = section.get<string>("defaultMode", "sidebar");
  const rawHosts = section.get<unknown>("allowedHosts", []);

  const locale: CodeVistaLocale = VALID_LOCALES.has(rawLocale as CodeVistaLocale)
    ? (rawLocale as CodeVistaLocale)
    : "auto";
  const defaultMode: CodeVistaDefaultMode = VALID_MODES.has(rawMode as CodeVistaDefaultMode)
    ? (rawMode as CodeVistaDefaultMode)
    : "sidebar";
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
  };
}

export function resolveLocale(configured: CodeVistaLocale, uiLanguage = vscode.env.language): ResolvedLocale {
  if (configured === "en" || configured === "vi") {
    return configured;
  }
  return uiLanguage.toLowerCase().startsWith("vi") ? "vi" : "en";
}
