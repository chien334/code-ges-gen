import { sha256Base64Url, timingSafeEqualStr } from "./crypto.ts";

export interface ValidatedAuthorizeParams {
  client_id: "codevista";
  response_type: "code";
  redirect_uri: string;
  redirect_origin: string;
  code_challenge: string;
  code_challenge_method: "S256";
  state: string;
  device_id: string | null;
  client_type: string | null;
}

const LOOPBACK_REDIRECT_RE = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/callback$/;
const CODE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;
const CODE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const SINGLE_LABEL_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateOptionalDeviceField(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLen || CONTROL_CHAR_RE.test(trimmed)) return null;
  return trimmed;
}

export function validateEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || CONTROL_CHAR_RE.test(normalized)) return null;
  if (!EMAIL_RE.test(normalized)) return null;
  return normalized;
}

export function validateRedirectUri(raw: unknown): { ok: true; redirect_uri: string; origin: string } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) {
    return { ok: false, error: "redirect_uri is required" };
  }
  if (CONTROL_CHAR_RE.test(raw) || raw.includes("@") || raw.includes("?") || raw.includes("#")) {
    return { ok: false, error: "redirect_uri must be an exact loopback callback without userinfo, query, or fragment" };
  }
  const match = LOOPBACK_REDIRECT_RE.exec(raw);
  if (!match) {
    return { ok: false, error: "redirect_uri must match http://127.0.0.1:<port>/callback, http://localhost:<port>/callback, or http://[::1]:<port>/callback" };
  }
  const port = Number.parseInt(match[2] ?? "", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: "redirect_uri port must be between 1 and 65535" };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "redirect_uri is not a valid URL" };
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/callback" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    return { ok: false, error: "redirect_uri failed strict RFC 8252 loopback checks" };
  }
  return { ok: true, redirect_uri: raw, origin: parsed.origin };
}

export function validateAuthorizeParams(input: {
  client_id?: unknown;
  response_type?: unknown;
  redirect_uri?: unknown;
  code_challenge?: unknown;
  code_challenge_method?: unknown;
  state?: unknown;
  device_id?: unknown;
  client_type?: unknown;
}): { ok: true; value: ValidatedAuthorizeParams } | { ok: false; error: string } {
  if (input.client_id !== "codevista") {
    return { ok: false, error: "client_id must be codevista" };
  }
  if (input.response_type !== "code") {
    return { ok: false, error: "response_type must be code" };
  }
  if (input.code_challenge_method !== "S256") {
    return { ok: false, error: "code_challenge_method must be S256" };
  }
  if (typeof input.code_challenge !== "string" || !CODE_CHALLENGE_RE.test(input.code_challenge)) {
    return { ok: false, error: "code_challenge must be 43-128 base64url characters" };
  }
  if (
    typeof input.state !== "string" ||
    input.state.length < 8 ||
    input.state.length > 256 ||
    CONTROL_CHAR_RE.test(input.state)
  ) {
    return { ok: false, error: "state must be 8-256 printable characters" };
  }

  const redirect = validateRedirectUri(input.redirect_uri);
  if (!redirect.ok) {
    return { ok: false, error: redirect.error };
  }

  if (input.device_id !== undefined && input.device_id !== "" && validateOptionalDeviceField(input.device_id, 128) === null) {
    return { ok: false, error: "invalid device_id" };
  }
  if (input.client_type !== undefined && input.client_type !== "" && validateOptionalDeviceField(input.client_type, 64) === null) {
    return { ok: false, error: "invalid client_type" };
  }

  return {
    ok: true,
    value: {
      client_id: "codevista",
      response_type: "code",
      redirect_uri: redirect.redirect_uri,
      redirect_origin: redirect.origin,
      code_challenge: input.code_challenge,
      code_challenge_method: "S256",
      state: input.state,
      device_id: validateOptionalDeviceField(input.device_id, 128),
      client_type: validateOptionalDeviceField(input.client_type, 64),
    },
  };
}

export function validateCodeVerifier(raw: unknown): raw is string {
  return typeof raw === "string" && CODE_VERIFIER_RE.test(raw);
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (!validateCodeVerifier(codeVerifier)) return false;
  const computed = sha256Base64Url(codeVerifier);
  return timingSafeEqualStr(computed, expectedChallenge);
}

function parseIPv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const val = Number.parseInt(part, 10);
    if (val < 0 || val > 255) return null;
    octets.push(val);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function isAllowedPrivateOrLoopbackIPv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  return false;
}

function parseIPv6Hextets(rawAddr: string): number[] | null {
  let addr = rawAddr.toLowerCase();
  if (addr.includes("%")) {
    addr = addr.slice(0, addr.indexOf("%"));
  }
  if (!addr) return null;

  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (segStr: string): number[] | null => {
    if (segStr === "") return [];
    const parts = segStr.split(":");
    const result: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i] ?? "";
      if (part.includes(".")) {
        // Embedded IPv4 only allowed at the end of IPv6 address
        if (i !== parts.length - 1) return null;
        const v4 = parseIPv4Octets(part);
        if (!v4) return null;
        result.push((v4[0] << 8) | v4[1]);
        result.push((v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        result.push(Number.parseInt(part, 16));
      }
    }
    return result;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(doubleColonParts[0] ?? "");
    if (!groups || groups.length !== 8) return null;
    return groups;
  }

  const left = parseSegmentList(doubleColonParts[0] ?? "");
  const right = parseSegmentList(doubleColonParts[1] ?? "");
  if (!left || !right) return null;
  const zerosNeeded = 8 - (left.length + right.length);
  if (zerosNeeded < 1) return null;
  return [...left, ...new Array<number>(zerosNeeded).fill(0), ...right];
}

function isAllowedIPv6(rawHost: string): boolean {
  const unwrapped = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  const groups = parseIPv6Hextets(unwrapped);
  if (!groups || groups.length !== 8) return false;

  // ::1 loopback
  const isLoopback =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1;
  if (isLoopback) return true;

  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const isV4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (isV4Mapped) {
    const hi = groups[6]!;
    const lo = groups[7]!;
    const octets: [number, number, number, number] = [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
    return isAllowedPrivateOrLoopbackIPv4(octets);
  }

  // fc00::/7 Unique Local Address (fc00..fdff)
  if ((groups[0]! & 0xfe00) === 0xfc00) {
    return true;
  }

  return false;
}

export interface UpstreamValidationOptions {
  allowedUpstreamHosts?: readonly string[];
  allowExternalUpstream?: boolean;
}

function isHostAllowlisted(host: string, allowlist: readonly string[]): boolean {
  for (const rawRule of allowlist) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (rule.startsWith("*.")) {
      const suffix = rule.slice(1); // ".example.com"
      if (suffix.length > 2 && host.endsWith(suffix) && host.length > suffix.length) {
        return true;
      }
      continue;
    }
    if (host === rule) {
      return true;
    }
  }
  return false;
}

export function validateInternalApiBase(
  raw: unknown,
  options?: UpstreamValidationOptions,
): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "api_base must be a URL string" };
  }
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: "api_base is required" };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "api_base is not a valid URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "api_base protocol must be http or https" };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, error: "api_base must not contain embedded credentials" };
  }
  if (parsed.hash !== "") {
    return { ok: false, error: "api_base must not contain a URL fragment" };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith(".")) {
    return { ok: false, error: "api_base hostname is invalid" };
  }

  // IPv6 literal
  if (host.startsWith("[") || host.includes(":")) {
    if (!isAllowedIPv6(host)) {
      return { ok: false, error: "Public or disallowed IPv6 address in api_base; only ::1 and fc00::/7 are allowed" };
    }
    return { ok: true, url: trimmed.replace(/\/+$/, "") };
  }

  // IPv4 literal (note: URL parser normalizes decimal/hex/octal IPv4 into dotted-quad)
  const ipv4 = parseIPv4Octets(host);
  if (ipv4) {
    if (!isAllowedPrivateOrLoopbackIPv4(ipv4)) {
      return {
        ok: false,
        error: "Public or non-RFC1918 IPv4 address in api_base is forbidden; only 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, and 127.0.0.0/8 are allowed",
      };
    }
    return { ok: true, url: trimmed.replace(/\/+$/, "") };
  }

  // Exact Docker desktop host
  if (host === "host.docker.internal") {
    return { ok: true, url: trimmed.replace(/\/+$/, "") };
  }

  // Single-label Docker internal service name (e.g. mock-llm, ollama, vllm, localhost)
  if (!host.includes(".")) {
    if (!SINGLE_LABEL_HOST_RE.test(host) || /^\d+$/.test(host) || /^0x[0-9a-f]+$/.test(host)) {
      return { ok: false, error: "Invalid internal service hostname in api_base" };
    }
    return { ok: true, url: trimmed.replace(/\/+$/, "") };
  }

  // Multi-label internal domains: *.local, *.internal, *.lan
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((label) => !DNS_LABEL_RE.test(label))) {
    return { ok: false, error: "Invalid hostname format in api_base" };
  }
  const tld = labels[labels.length - 1];
  if (tld === "local" || tld === "internal" || tld === "lan") {
    return { ok: true, url: trimmed.replace(/\/+$/, "") };
  }

  const allowedList = options?.allowedUpstreamHosts ?? [];
  const externalAllowed = options?.allowExternalUpstream === true || isHostAllowlisted(host, allowedList);
  if (externalAllowed) {
    if (parsed.protocol !== "https:") {
      return {
        ok: false,
        error: `External upstream host "${host}" must use https://`,
      };
    }
    return { ok: true, url: trimmed.replace(/\/+$/, "") };
  }

  return {
    ok: false,
    error: `External domain "${host}" is forbidden; allowlist it via ALLOWED_UPSTREAM_HOSTS or use an internal host (RFC1918 IP, Docker service, host.docker.internal, *.local, *.internal, *.lan)`,
  };
}
