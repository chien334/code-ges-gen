/// <reference lib="dom" />

import { createIcon } from "./icons.js";

export interface FileReference {
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
}

export interface MarkdownRenderLabels {
  readonly copy?: string;
  readonly copied?: string;
  readonly insert?: string;
  readonly diff?: string;
  readonly code?: string;
}

export interface MarkdownRenderOptions {
  readonly onOpenFile?: (path: string, line?: number, column?: number) => void;
  readonly onCopyCode?: (code: string, button: HTMLButtonElement) => void;
  readonly onInsertCode?: (code: string) => void;
  readonly onDiffCode?: (code: string, language: string) => void;
  readonly labels?: MarkdownRenderLabels;
}

const ALLOWED_PROTOCOLS = new Set(["https:", "http:", "file:"]);
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/g;

export function sanitizeLinkHref(raw: string): string | undefined {
  const cleaned = raw.replace(CONTROL_CHAR_RE, "").trim();
  if (!cleaned) {
    return undefined;
  }
  try {
    const parsed = new URL(cleaned);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

function decodeFileUriPath(raw: string): string | undefined {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol.toLowerCase() !== "file:") {
      return undefined;
    }
    const decoded = decodeURIComponent(parsed.pathname);
    if (/^\/[A-Za-z]:\//.test(decoded)) {
      return decoded.slice(1);
    }
    return decoded;
  } catch {
    return undefined;
  }
}

const FILE_EXT_RE = /\.[a-zA-Z0-9]{1,10}$/;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function parseFileReference(raw: string): FileReference | undefined {
  const trimmed = raw.trim().replace(/^["'`(<[]+|[>"'`),\]]+$/g, "");
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.toLowerCase().startsWith("file://")) {
    const hashIndex = trimmed.indexOf("#");
    const uriPart = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
    const fragment = hashIndex === -1 ? "" : trimmed.slice(hashIndex + 1);
    const filePath = decodeFileUriPath(uriPart);
    if (!filePath) {
      return undefined;
    }
    const loc = parseLineFragment(fragment);
    return { path: filePath, ...loc };
  }

  if (SCHEME_PREFIX_RE.test(trimmed) && !/^[A-Za-z]:[\\/]/.test(trimmed)) {
    return undefined;
  }

  const hashMatch = /^(.+?)#L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/i.exec(trimmed);
  if (hashMatch) {
    const candidatePath = hashMatch[1];
    if (!looksLikeFilePath(candidatePath)) {
      return undefined;
    }
    const line = Number(hashMatch[2]);
    const column = hashMatch[3] ? Number(hashMatch[3]) : undefined;
    return { path: candidatePath, line, ...(column ? { column } : {}) };
  }

  const colonMatch = /^(.+?):(\d+)(?::(\d+))?$/.exec(trimmed);
  if (colonMatch) {
    const candidatePath = colonMatch[1];
    if (!looksLikeFilePath(candidatePath)) {
      return undefined;
    }
    const line = Number(colonMatch[2]);
    const column = colonMatch[3] ? Number(colonMatch[3]) : undefined;
    return { path: candidatePath, line, ...(column ? { column } : {}) };
  }

  return undefined;
}

function parseLineFragment(fragment: string): { line?: number; column?: number } {
  if (!fragment) {
    return {};
  }
  const match = /^L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/i.exec(fragment);
  if (!match) {
    return {};
  }
  const line = Number(match[1]);
  const column = match[2] ? Number(match[2]) : undefined;
  return { line, ...(column ? { column } : {}) };
}

function looksLikeFilePath(candidate: string): boolean {
  if (!candidate || candidate.includes(" ") || candidate.startsWith("//")) {
    return false;
  }
  return candidate.includes("/") || candidate.includes("\\") || FILE_EXT_RE.test(candidate);
}

const TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|continue|import|export|from|type|interface|class|extends|implements|new|async|await|try|catch|finally|throw|yield|def|fn|pub|struct|enum|impl|match|use|package|go|defer|true|false|null|undefined|void|readonly)\b|\b[A-Z][A-Za-z0-9_]*\b)/g;

function classifyToken(token: string): string | undefined {
  if (token.startsWith("//") || token.startsWith("/*") || token.startsWith("#")) {
    return "tok-comment";
  }
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
    return "tok-string";
  }
  if (/^\d/.test(token)) {
    return "tok-number";
  }
  if (/^[A-Z]/.test(token)) {
    return "tok-type";
  }
  return "tok-keyword";
}

const MAX_HIGHLIGHT_CHARS = 20_000;
const MAX_MARKDOWN_CHARS = 80_000;
const MAX_INLINE_DEPTH = 6;

function highlightCodeInto(codeEl: HTMLElement, code: string): void {
  if (code.length > MAX_HIGHLIGHT_CHARS) {
    codeEl.textContent = code;
    return;
  }
  TOKEN_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null = TOKEN_RE.exec(code);
  while (match !== null) {
    if (match.index > lastIndex) {
      codeEl.appendChild(document.createTextNode(code.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.length === 0) {
      break;
    }
    const cls = classifyToken(token);
    if (cls) {
      const span = document.createElement("span");
      span.className = cls;
      span.textContent = token;
      codeEl.appendChild(span);
    } else {
      codeEl.appendChild(document.createTextNode(token));
    }
    lastIndex = match.index + token.length;
    match = TOKEN_RE.exec(code);
  }
  if (lastIndex < code.length) {
    codeEl.appendChild(document.createTextNode(code.slice(lastIndex)));
  }
}

function createCodeBlock(language: string, code: string, options: MarkdownRenderOptions): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "cv-code-block";

  const header = document.createElement("div");
  header.className = "cv-code-header";

  const langBadge = document.createElement("span");
  langBadge.className = "cv-code-lang";
  langBadge.textContent = language || options.labels?.code || "text";
  header.appendChild(langBadge);

  const actions = document.createElement("div");
  actions.className = "cv-code-actions";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "cv-code-btn";
  copyBtn.appendChild(createIcon("copy", 12));
  const copyLabel = document.createElement("span");
  copyLabel.textContent = options.labels?.copy ?? "Copy";
  copyBtn.appendChild(copyLabel);
  copyBtn.addEventListener("click", () => {
    if (options.onCopyCode) {
      options.onCopyCode(code, copyBtn);
      return;
    }
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(code);
    }
    copyLabel.textContent = options.labels?.copied ?? "Copied";
    setTimeout(() => {
      copyLabel.textContent = options.labels?.copy ?? "Copy";
    }, 1500);
  });
  actions.appendChild(copyBtn);

  if (options.onInsertCode) {
    const insertBtn = document.createElement("button");
    insertBtn.type = "button";
    insertBtn.className = "cv-code-btn";
    insertBtn.appendChild(createIcon("insert", 12));
    const insertLabel = document.createElement("span");
    insertLabel.textContent = options.labels?.insert ?? "Insert";
    insertBtn.appendChild(insertLabel);
    insertBtn.addEventListener("click", () => {
      options.onInsertCode?.(code);
    });
    actions.appendChild(insertBtn);
  }

  if (options.onDiffCode) {
    const diffBtn = document.createElement("button");
    diffBtn.type = "button";
    diffBtn.className = "cv-code-btn";
    diffBtn.appendChild(createIcon("diff", 12));
    const diffLabel = document.createElement("span");
    diffLabel.textContent = options.labels?.diff ?? "Diff";
    diffBtn.appendChild(diffLabel);
    diffBtn.addEventListener("click", () => {
      options.onDiffCode?.(code, language);
    });
    actions.appendChild(diffBtn);
  }

  header.appendChild(actions);
  wrapper.appendChild(header);

  const pre = document.createElement("pre");
  pre.className = "cv-code-pre";
  const codeEl = document.createElement("code");
  highlightCodeInto(codeEl, code);
  pre.appendChild(codeEl);
  wrapper.appendChild(pre);

  return wrapper;
}

function createFileLinkButton(label: string, ref: FileReference, options: MarkdownRenderOptions, isCode = false): HTMLElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = isCode ? "cv-file-link cv-file-link-code" : "cv-file-link";
  btn.title = ref.line ? `${ref.path}:${ref.line}` : ref.path;
  if (isCode) {
    const code = document.createElement("code");
    code.textContent = label;
    btn.appendChild(code);
  } else {
    btn.textContent = label;
  }
  btn.addEventListener("click", () => {
    options.onOpenFile?.(ref.path, ref.line, ref.column);
  });
  return btn;
}

const BARE_FILE_RE = /(?:file:\/\/[^\s)]+|(?:[A-Za-z]:[\\/]|\/|\.{1,2}\/|[a-zA-Z0-9_.-]+\/)[a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]{1,10}(?:#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?|:\d+(?::\d+)?))/g;

function appendTextWithBareFileRefs(parent: Node, text: string, options: MarkdownRenderOptions): void {
  if (!options.onOpenFile) {
    parent.appendChild(document.createTextNode(text));
    return;
  }
  BARE_FILE_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null = BARE_FILE_RE.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    const ref = parseFileReference(token);
    if (ref) {
      parent.appendChild(createFileLinkButton(token, ref, options));
    } else {
      parent.appendChild(document.createTextNode(token));
    }
    lastIndex = match.index + token.length;
    match = BARE_FILE_RE.exec(text);
  }
  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

// Never share a stateful `/g` RegExp instance across recursive `renderInlineInto` calls:
// resetting `.lastIndex = 0` inside recursion causes the outer `while` loop to re-match
// the exact same token forever, freezing the webview renderer thread.
const INLINE_RE_SOURCE =
  "(`[^`]+`|\\[[^\\]]+\\]\\([^)]+\\)|\\*\\*(?:(?!\\*\\*)[^\\n])+\\*\\*|(?<![A-Za-z0-9])__(?:(?!__)[^\\n])+__(?![A-Za-z0-9])|~~(?:(?!~~)[^\\n])+~~|\\*[^*\\n]+\\*|(?<![A-Za-z0-9])_[^_\\n]+_(?![A-Za-z0-9]))";

function renderInlineInto(parent: Node, text: string, options: MarkdownRenderOptions, depth = 0): void {
  if (!text) {
    return;
  }
  if (depth >= MAX_INLINE_DEPTH) {
    appendTextWithBareFileRefs(parent, text, options);
    return;
  }

  const inlineRe = new RegExp(INLINE_RE_SOURCE, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null = inlineRe.exec(text);
  while (match !== null) {
    const token = match[0];
    if (token.length === 0 || match.index < lastIndex) {
      break;
    }
    if (match.index > lastIndex) {
      appendTextWithBareFileRefs(parent, text.slice(lastIndex, match.index), options);
    }
    if (token.startsWith("`") && token.endsWith("`")) {
      const inner = token.slice(1, -1);
      const ref = options.onOpenFile ? parseFileReference(inner) : undefined;
      if (ref) {
        parent.appendChild(createFileLinkButton(inner, ref, options, true));
      } else {
        const code = document.createElement("code");
        code.className = "cv-inline-code";
        code.textContent = inner;
        parent.appendChild(code);
      }
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const label = linkMatch[1];
        const rawHref = linkMatch[2].trim();
        const fileRef = options.onOpenFile ? parseFileReference(rawHref) : undefined;
        if (fileRef) {
          parent.appendChild(createFileLinkButton(label, fileRef, options));
        } else {
          const safeHref = sanitizeLinkHref(rawHref);
          if (safeHref) {
            const anchor = document.createElement("a");
            anchor.className = "cv-link";
            anchor.href = safeHref;
            anchor.target = "_blank";
            anchor.rel = "noopener noreferrer";
            anchor.textContent = label;
            parent.appendChild(anchor);
          } else {
            parent.appendChild(document.createTextNode(label));
          }
        }
      } else {
        parent.appendChild(document.createTextNode(token));
      }
    } else if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      const strong = document.createElement("strong");
      renderInlineInto(strong, token.slice(2, -2), options, depth + 1);
      parent.appendChild(strong);
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      const del = document.createElement("del");
      renderInlineInto(del, token.slice(2, -2), options, depth + 1);
      parent.appendChild(del);
    } else if (
      (token.startsWith("*") && token.endsWith("*")) ||
      (token.startsWith("_") && token.endsWith("_"))
    ) {
      const em = document.createElement("em");
      renderInlineInto(em, token.slice(1, -1), options, depth + 1);
      parent.appendChild(em);
    } else {
      parent.appendChild(document.createTextNode(token));
    }
    lastIndex = match.index + token.length;
    inlineRe.lastIndex = lastIndex;
    match = inlineRe.exec(text);
  }
  if (lastIndex < text.length) {
    appendTextWithBareFileRefs(parent, text.slice(lastIndex), options);
  }
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableCells(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

const ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;

function isBlockBoundary(line: string, nextLine: string | undefined): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return true;
  }
  if (/^```/.test(trimmed)) {
    return true;
  }
  if (/^#{1,4}\s+/.test(trimmed)) {
    return true;
  }
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith(">")) {
    return true;
  }
  if (/^\s*(?:[-*]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/.test(line)) {
    return true;
  }
  if (trimmed.includes("|") && nextLine && isTableSeparator(nextLine)) {
    return true;
  }
  return false;
}

export function renderMarkdown(markdown: string, options: MarkdownRenderOptions = {}): DocumentFragment {
  const frag = document.createDocumentFragment();
  if (!markdown) {
    return frag;
  }
  if (markdown.length > MAX_MARKDOWN_CHARS) {
    const pre = document.createElement("pre");
    pre.className = "cv-pre-compact";
    pre.textContent = markdown;
    frag.appendChild(pre);
    return frag;
  }

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    const fenceMatch = /^```([^\s`]*)/.exec(trimmed);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? "";
      idx += 1;
      const codeLines: string[] = [];
      while (idx < lines.length && !lines[idx].trim().startsWith("```")) {
        codeLines.push(lines[idx]);
        idx += 1;
      }
      if (idx < lines.length && lines[idx].trim().startsWith("```")) {
        idx += 1;
      }
      frag.appendChild(createCodeBlock(lang, codeLines.join("\n"), options));
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const heading = document.createElement(`h${level}`);
      heading.className = `cv-md-h${level}`;
      renderInlineInto(heading, headingMatch[2], options);
      frag.appendChild(heading);
      idx += 1;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      const hr = document.createElement("hr");
      hr.className = "cv-md-hr";
      frag.appendChild(hr);
      idx += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (idx < lines.length && lines[idx].trim().startsWith(">")) {
        quoteLines.push(lines[idx].trim().replace(/^>\s?/, ""));
        idx += 1;
      }
      const firstAlert = ALERT_RE.exec(quoteLines[0] ?? "");
      if (firstAlert) {
        const alertType = firstAlert[1].toLowerCase();
        const box = document.createElement("div");
        box.className = `cv-alert cv-alert-${alertType}`;
        const title = document.createElement("div");
        title.className = "cv-alert-title";
        title.textContent = firstAlert[1].toUpperCase();
        box.appendChild(title);
        const bodyLines = [firstAlert[2], ...quoteLines.slice(1)].filter(Boolean);
        if (bodyLines.length > 0) {
          const body = document.createElement("div");
          body.className = "cv-alert-body";
          renderInlineInto(body, bodyLines.join(" "), options);
          box.appendChild(body);
        }
        frag.appendChild(box);
      } else {
        const bq = document.createElement("blockquote");
        bq.className = "cv-blockquote";
        renderInlineInto(bq, quoteLines.join("\n"), options);
        frag.appendChild(bq);
      }
      continue;
    }

    if (trimmed.includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      const headers = splitTableCells(line);
      idx += 2;
      const rows: string[][] = [];
      while (idx < lines.length && lines[idx].includes("|") && lines[idx].trim() !== "") {
        rows.push(splitTableCells(lines[idx]));
        idx += 1;
      }
      const wrap = document.createElement("div");
      wrap.className = "cv-table-wrap";
      const table = document.createElement("table");
      table.className = "cv-table";
      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      for (const cell of headers) {
        const th = document.createElement("th");
        th.scope = "col";
        renderInlineInto(th, cell, options);
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);
      const tbody = document.createElement("tbody");
      for (const row of rows) {
        const tr = document.createElement("tr");
        for (let c = 0; c < headers.length; c += 1) {
          const td = document.createElement("td");
          renderInlineInto(td, row[c] ?? "", options);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      frag.appendChild(wrap);
      continue;
    }

    const taskMatch = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (taskMatch) {
      const list = document.createElement("ul");
      list.className = "cv-checklist";
      while (idx < lines.length) {
        const itemMatch = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[idx]);
        if (!itemMatch) {
          break;
        }
        const li = document.createElement("li");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.disabled = true;
        checkbox.checked = itemMatch[1].toLowerCase() === "x";
        li.appendChild(checkbox);
        const span = document.createElement("span");
        renderInlineInto(span, itemMatch[2], options);
        li.appendChild(span);
        list.appendChild(li);
        idx += 1;
      }
      frag.appendChild(list);
      continue;
    }

    const ulMatch = /^\s*[-*]\s+(.*)$/.exec(line);
    if (ulMatch) {
      const ul = document.createElement("ul");
      ul.className = "cv-list";
      while (idx < lines.length) {
        const itemMatch = /^\s*[-*]\s+(.*)$/.exec(lines[idx]);
        if (!itemMatch || /^\s*\[[ xX]\]\s+/.test(itemMatch[1])) {
          break;
        }
        const li = document.createElement("li");
        renderInlineInto(li, itemMatch[1], options);
        ul.appendChild(li);
        idx += 1;
      }
      frag.appendChild(ul);
      continue;
    }

    const olMatch = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (olMatch) {
      const ol = document.createElement("ol");
      ol.className = "cv-list";
      while (idx < lines.length) {
        const itemMatch = /^\s*\d+\.\s+(.*)$/.exec(lines[idx]);
        if (!itemMatch) {
          break;
        }
        const li = document.createElement("li");
        renderInlineInto(li, itemMatch[1], options);
        ol.appendChild(li);
        idx += 1;
      }
      frag.appendChild(ol);
      continue;
    }

    const paraLines: string[] = [trimmed];
    idx += 1;
    while (idx < lines.length && !isBlockBoundary(lines[idx], lines[idx + 1])) {
      paraLines.push(lines[idx].trim());
      idx += 1;
    }
    const p = document.createElement("p");
    p.className = "cv-paragraph";
    renderInlineInto(p, paraLines.join("\n"), options);
    frag.appendChild(p);
  }

  return frag;
}
