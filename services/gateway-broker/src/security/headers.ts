export interface SecurityHeaderOptions {
  type: "html" | "json";
  cspNonce?: string;
  formActionOrigins?: string[];
}

export function buildSecurityHeaders(options: SecurityHeaderOptions): Record<string, string> {
  const csp =
    options.type === "html"
      ? [
          "default-src 'none'",
          `script-src 'nonce-${options.cspNonce ?? ""}'`,
          `style-src 'nonce-${options.cspNonce ?? ""}'`,
          "img-src 'self' data:",
          "connect-src 'self'",
          `form-action 'self'${options.formActionOrigins && options.formActionOrigins.length > 0 ? " " + options.formActionOrigins.join(" ") : ""}`,
          "base-uri 'none'",
          "frame-ancestors 'none'",
        ].join("; ")
      : "default-src 'none'; frame-ancestors 'none'";

  return {
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": csp,
    "Cache-Control": "no-store",
    Pragma: "no-cache",
  };
}

export function withSecurityHeaders(res: Response, options: SecurityHeaderOptions): Response {
  const secHeaders = buildSecurityHeaders(options);
  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(secHeaders)) {
    headers.set(key, value);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    ...buildSecurityHeaders({ type: "json" }),
    ...extraHeaders,
  });
  return new Response(JSON.stringify(body), { status, headers });
}

export function htmlResponse(
  html: string,
  status = 200,
  cspNonce = "",
  extraHeaders?: Record<string, string>,
  formActionOrigins?: string[],
): Response {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    ...buildSecurityHeaders({ type: "html", cspNonce, formActionOrigins }),
    ...extraHeaders,
  });
  return new Response(html, { status, headers });
}

export interface ServerIpProvider {
  requestIP?: (req: Request) => { address: string } | null;
}

export function getClientIp(req: Request, server?: ServerIpProvider, trustProxy = false): string {
  if (trustProxy) {
    const xff = req.headers.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first;
    }
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  const socketIp = server?.requestIP?.(req)?.address;
  if (socketIp) return socketIp;
  return "127.0.0.1";
}

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const pair of cookieHeader.split(";")) {
    const idx = pair.indexOf("=");
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    try {
      map.set(name, decodeURIComponent(rawVal));
    } catch {
      map.set(name, rawVal);
    }
  }
  return map;
}

export function formatCookie(
  name: string,
  value: string,
  opts: {
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: "Lax" | "Strict";
    path?: string;
    maxAgeSeconds?: number;
  },
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path ?? "/"}`);
  parts.push(`SameSite=${opts.sameSite ?? "Lax"}`);
  if (opts.httpOnly) parts.push("HttpOnly");
  if (opts.secure) parts.push("Secure");
  if (opts.maxAgeSeconds !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`);
  return parts.join("; ");
}
