import { describe, expect, test } from "bun:test"
import type { GatewayStatus, IntegrationAttempt } from "@codevista/client/promise"
import {
  createGatewayAuthState,
  extractDeviceUserCode,
  GATEWAY_COPY_RESET_MS,
  GATEWAY_OAUTH_BROWSER_METHOD,
  GATEWAY_OAUTH_DEVICE_METHOD,
  GATEWAY_POLL_INTERVAL_MS,
  type GatewayAuthEffect,
  type GatewayAuthEvent,
  type GatewayAuthState,
  isGatewayLocked,
  parseSafeHttpUrl,
  selectGatewayAuthView,
  transitionGatewayAuth,
} from "./machine"

function makeStatus(overrides: Partial<GatewayStatus> = {}): GatewayStatus {
  return {
    configured: true,
    authenticated: false,
    requireAuth: true,
    lockProviders: true,
    allowDeviceFlow: true,
    managed: true,
    apiBaseUrl: "https://gateway.example.test/v1",
    brokerBaseUrl: "https://auth.example.test",
    models: [],
    reason: "not_signed_in",
    ...overrides,
  }
}

function makeAttempt(overrides: Partial<IntegrationAttempt> = {}): IntegrationAttempt {
  return {
    attemptID: "con_1",
    url: "https://auth.example.test/oauth/authorize?client_id=codevista",
    instructions: "Open the browser to sign in with your CodeVista Gateway account.",
    mode: "auto",
    paste: true,
    time: { created: 100, expires: 700 },
    ...overrides,
  }
}

function step(state: GatewayAuthState, event: GatewayAuthEvent) {
  return transitionGatewayAuth(state, event)
}

function replay(events: readonly GatewayAuthEvent[], initial = createGatewayAuthState()) {
  let state = initial
  let effects: readonly GatewayAuthEffect[] = []

  for (const event of events) {
    const next = transitionGatewayAuth(state, event)
    state = next.state
    effects = next.effects
  }

  return { state, effects }
}

describe("gateway auth helpers", () => {
  test("locks only when configured, requireAuth, and not authenticated", () => {
    expect(isGatewayLocked(undefined)).toBe(false)
    expect(isGatewayLocked(makeStatus({ configured: false }))).toBe(false)
    expect(isGatewayLocked(makeStatus({ requireAuth: false }))).toBe(false)
    expect(isGatewayLocked(makeStatus({ authenticated: true }))).toBe(false)
    expect(isGatewayLocked(makeStatus())).toBe(true)
  })

  test("allows only http and https URLs", () => {
    expect(parseSafeHttpUrl("https://auth.example.test/login?a=1")).toBe("https://auth.example.test/login?a=1")
    expect(parseSafeHttpUrl("http://127.0.0.1:4096/callback")).toBe("http://127.0.0.1:4096/callback")
    expect(parseSafeHttpUrl("  https://auth.example.test  ")).toBe("https://auth.example.test/")
    expect(parseSafeHttpUrl("javascript:alert(1)")).toBeUndefined()
    expect(parseSafeHttpUrl("data:text/html,<h1>x</h1>")).toBeUndefined()
    expect(parseSafeHttpUrl("file:///etc/passwd")).toBeUndefined()
    expect(parseSafeHttpUrl("not a url")).toBeUndefined()
    expect(parseSafeHttpUrl("")).toBeUndefined()
    expect(parseSafeHttpUrl(undefined)).toBeUndefined()
  })

  test("extracts device user code from query param or instructions", () => {
    expect(
      extractDeviceUserCode(
        makeAttempt({
          url: "https://auth.example.test/device?user_code=ABCD-1234",
          instructions: "Open https://auth.example.test/device and enter code: WXYZ-9999",
        }),
      ),
    ).toBe("ABCD-1234")

    expect(
      extractDeviceUserCode(
        makeAttempt({
          url: "https://auth.example.test/device",
          instructions: "Open https://auth.example.test/device and enter code: WXYZ-9999",
        }),
      ),
    ).toBe("WXYZ-9999")

    expect(
      extractDeviceUserCode(
        makeAttempt({
          url: "https://auth.example.test/device",
          instructions: "Open the browser to sign in.",
        }),
      ),
    ).toBeUndefined()
  })
})

describe("gateway auth state machine", () => {
  test("fetches status on server attach and ignores silent background failures", () => {
    const attached = step(createGatewayAuthState(), { type: "server.changed", serverKey: "http://127.0.0.1:4096" })
    expect(attached.effects).toEqual([
      { type: "status.fetch", serverKey: "http://127.0.0.1:4096", seq: 2, verify: false },
    ])

    const failed = step(attached.state, { type: "status.failed", seq: 2, error: "offline" })
    const view = selectGatewayAuthView(failed.state)
    expect(view.locked).toBe(false)
    expect(view.statusError).toBeUndefined()

    const stale = step(failed.state, { type: "status.loaded", seq: 2, status: makeStatus() })
    expect(stale.state).toBe(failed.state)

    const verify = step(failed.state, { type: "status.refresh", verify: true })
    expect(verify.effects).toEqual([
      { type: "status.fetch", serverKey: "http://127.0.0.1:4096", seq: 3, verify: true },
    ])
    expect(selectGatewayAuthView(verify.state).verifying).toBe(true)

    const verifyFailed = step(verify.state, { type: "status.failed", seq: 3, error: "broker unreachable" })
    expect(selectGatewayAuthView(verifyFailed.state).statusError).toBe("broker unreachable")
    expect(selectGatewayAuthView(verifyFailed.state).verifying).toBe(false)
  })

  test("browser OAuth flow opens validated URL, polls, handles paste, and unlocks on status_changed", () => {
    const ready = replay([
      { type: "server.changed", serverKey: "sidecar" },
      { type: "status.loaded", seq: 2, status: makeStatus({ reason: "expired" }) },
    ])

    expect(selectGatewayAuthView(ready.state).locked).toBe(true)
    expect(selectGatewayAuthView(ready.state).reason).toBe("expired")

    const starting = step(ready.state, { type: "oauth.start", method: GATEWAY_OAUTH_BROWSER_METHOD })
    expect(starting.effects).toEqual([
      { type: "oauth.connect", serverKey: "sidecar", seq: 2, method: GATEWAY_OAUTH_BROWSER_METHOD },
    ])

    // Duplicate click while starting is ignored.
    expect(step(starting.state, { type: "oauth.start", method: GATEWAY_OAUTH_BROWSER_METHOD }).state).toBe(
      starting.state,
    )

    const attempt = makeAttempt()

    const waiting = step(starting.state, {
      type: "oauth.started",
      seq: 2,
      method: GATEWAY_OAUTH_BROWSER_METHOD,
      authorization: attempt,
    })

    expect(waiting.effects).toEqual([
      { type: "browser.open", seq: 2, url: attempt.url, trackFailure: true },
      { type: "poll.schedule", seq: 2, pollSeq: 1, delayMs: GATEWAY_POLL_INTERVAL_MS },
    ])

    // If browser failed to open, paste form opens automatically.
    const openFailed = step(waiting.state, { type: "browser.opened", seq: 2, opened: false })
    const openFailedFlow = selectGatewayAuthView(openFailed.state).flow
    expect(openFailedFlow.kind).toBe("waiting-browser")

    if (openFailedFlow.kind === "waiting-browser") {
      expect(openFailedFlow.browserFailed).toBe(true)
      expect(openFailedFlow.paste.kind).toBe("editing")
    }

    // Empty paste triggers required error.
    const emptyPaste = step(openFailed.state, { type: "paste.submitted" })
    const emptyFlow = selectGatewayAuthView(emptyPaste.state).flow

    if (emptyFlow.kind === "waiting-browser" && emptyFlow.paste.kind === "editing") {
      expect(emptyFlow.paste.error).toEqual({ type: "required" })
    }

    // Valid paste submits callback URL.
    const edited = step(emptyPaste.state, {
      type: "paste.changed",
      value: "http://127.0.0.1:9999/callback?code=abc&state=xyz",
    })

    const submitted = step(edited.state, { type: "paste.submitted" })
    expect(submitted.effects).toEqual([
      {
        type: "oauth.paste",
        serverKey: "sidecar",
        seq: 2,
        submitSeq: 2,
        attemptID: "con_1",
        code: "http://127.0.0.1:9999/callback?code=abc&state=xyz",
      },
    ])

    // Accepted paste reschedules poll quickly.
    const accepted = step(submitted.state, { type: "paste.accepted", seq: 2, submitSeq: 2 })
    expect(accepted.effects).toEqual([
      { type: "poll.stop" },
      { type: "poll.schedule", seq: 2, pollSeq: 2, delayMs: 250 },
    ])

    // SSE gateway.status_changed(authenticated=true) unlocks immediately, stops polling, and refreshes status.
    const unlocked = step(accepted.state, { type: "event.status_changed", authenticated: true })
    expect(selectGatewayAuthView(unlocked.state).locked).toBe(false)
    expect(selectGatewayAuthView(unlocked.state).flow.kind).toBe("idle")
    expect(unlocked.effects).toEqual([
      { type: "poll.stop" },
      { type: "status.fetch", serverKey: "sidecar", seq: 3, verify: false },
    ])
  })

  test("rejects non-http OAuth URL and cancels attempt on server", () => {
    const started = replay([
      { type: "server.changed", serverKey: "sidecar" },
      { type: "status.loaded", seq: 2, status: makeStatus() },
      { type: "oauth.start", method: GATEWAY_OAUTH_BROWSER_METHOD },
    ])

    const invalid = step(started.state, {
      type: "oauth.started",
      seq: 2,
      method: GATEWAY_OAUTH_BROWSER_METHOD,
      authorization: makeAttempt({ attemptID: "con_bad", url: "javascript:alert(1)" }),
    })

    expect(invalid.effects).toEqual([{ type: "oauth.cancel", serverKey: "sidecar", attemptID: "con_bad" }])
    const flow = selectGatewayAuthView(invalid.state).flow
    expect(flow).toEqual({ kind: "idle", seq: 3, error: { kind: "invalid_url" } })
  })

  test("cancels orphaned attempt when oauth.started arrives after cancel", () => {
    const cancelled = replay([
      { type: "server.changed", serverKey: "sidecar" },
      { type: "oauth.start", method: GATEWAY_OAUTH_BROWSER_METHOD },
      { type: "oauth.cancel" },
    ])

    const late = step(cancelled.state, {
      type: "oauth.started",
      seq: 2,
      method: GATEWAY_OAUTH_BROWSER_METHOD,
      authorization: makeAttempt({ attemptID: "con_orphan" }),
    })

    expect(late.state).toBe(cancelled.state)
    expect(late.effects).toEqual([{ type: "oauth.cancel", serverKey: "sidecar", attemptID: "con_orphan" }])
  })

  test("device OAuth flow exposes user code, copies with reset timer, polls, and handles expiry", () => {
    const waiting = replay([
      { type: "server.changed", serverKey: "sidecar" },
      { type: "status.loaded", seq: 2, status: makeStatus() },
      { type: "oauth.start", method: GATEWAY_OAUTH_DEVICE_METHOD },
      {
        type: "oauth.started",
        seq: 2,
        method: GATEWAY_OAUTH_DEVICE_METHOD,
        authorization: makeAttempt({
          attemptID: "con_dev",
          url: "https://auth.example.test/device?user_code=QWER-5678",
          instructions: "Open https://auth.example.test/device and enter code: QWER-5678",
          paste: undefined,
        }),
      },
    ])

    expect(waiting.effects).toEqual([{ type: "poll.schedule", seq: 2, pollSeq: 1, delayMs: GATEWAY_POLL_INTERVAL_MS }])
    const flow = selectGatewayAuthView(waiting.state).flow
    expect(flow.kind).toBe("waiting-device")

    if (flow.kind === "waiting-device") {
      expect(flow.userCode).toBe("QWER-5678")
    }

    const copying = step(waiting.state, { type: "code.copy" })
    expect(copying.effects).toEqual([{ type: "clipboard.write", seq: 2, copySeq: 2, text: "QWER-5678" }])

    const copied = step(copying.state, { type: "code.copied", seq: 2, copySeq: 2, copied: true })
    expect(copied.effects).toEqual([
      { type: "copy.timer.schedule", seq: 2, copySeq: 2, delayMs: GATEWAY_COPY_RESET_MS },
    ])

    const reset = step(copied.state, { type: "code.copy.reset", seq: 2, copySeq: 2 })
    const resetFlow = selectGatewayAuthView(reset.state).flow

    if (resetFlow.kind === "waiting-device") {
      expect(resetFlow.copiedSeq).toBeUndefined()
    }

    const expired = step(reset.state, {
      type: "poll.result",
      seq: 2,
      pollSeq: 1,
      outcome: { kind: "expired" },
    })

    expect(expired.effects).toEqual([{ type: "poll.stop" }])
    expect(selectGatewayAuthView(expired.state).flow).toEqual({
      kind: "idle",
      seq: 3,
      error: { kind: "expired" },
    })
  })

  test("auth_required and credential_updated events refresh gateway status reactively", () => {
    const authed = replay([
      { type: "server.changed", serverKey: "sidecar" },
      { type: "status.loaded", seq: 2, status: makeStatus({ authenticated: true, reason: undefined }) },
    ])

    expect(selectGatewayAuthView(authed.state).locked).toBe(false)

    const revoked = step(authed.state, {
      type: "event.auth_required",
      reason: "revoked",
      brokerUrl: "https://broker-2.example.test",
    })

    const revokedView = selectGatewayAuthView(revoked.state)
    expect(revokedView.locked).toBe(true)
    expect(revokedView.reason).toBe("revoked")
    expect(revokedView.brokerUrl).toBe("https://broker-2.example.test")
    expect(revoked.effects).toEqual([{ type: "status.fetch", serverKey: "sidecar", seq: 3, verify: false }])

    const credUpdated = step(revoked.state, { type: "event.credential_updated" })
    expect(credUpdated.effects).toEqual([{ type: "status.fetch", serverKey: "sidecar", seq: 4, verify: false }])
  })

  test("server switch, logout, and dispose clean up timers and cancel active attempt", () => {
    const waiting = replay([
      { type: "server.changed", serverKey: "server-a" },
      { type: "status.loaded", seq: 2, status: makeStatus() },
      { type: "oauth.start", method: GATEWAY_OAUTH_DEVICE_METHOD },
      {
        type: "oauth.started",
        seq: 2,
        method: GATEWAY_OAUTH_DEVICE_METHOD,
        authorization: makeAttempt({ attemptID: "con_a", url: "https://auth.example.test/device?user_code=AAAA-1111" }),
      },
    ])

    const switched = step(waiting.state, { type: "server.changed", serverKey: "server-b" })
    expect(switched.effects).toEqual([
      { type: "poll.stop" },
      { type: "oauth.cancel", serverKey: "server-a", attemptID: "con_a" },
      { type: "status.fetch", serverKey: "server-b", seq: 4, verify: false },
    ])

    const loggedOut = step(
      step(switched.state, { type: "status.loaded", seq: 4, status: makeStatus({ authenticated: true }) }).state,
      { type: "logout.requested" },
    )

    expect(loggedOut.effects).toEqual([{ type: "logout.run", serverKey: "server-b", seq: 5 }])
    expect(selectGatewayAuthView(loggedOut.state).loggingOut).toBe(true)

    const logoutDone = step(loggedOut.state, { type: "logout.succeeded", seq: 5 })
    expect(selectGatewayAuthView(logoutDone.state).locked).toBe(true)
    expect(logoutDone.effects).toEqual([{ type: "status.fetch", serverKey: "server-b", seq: 6, verify: false }])

    const disposed = step(waiting.state, { type: "disposed" })
    expect(disposed.effects).toEqual([
      { type: "poll.stop" },
      { type: "oauth.cancel", serverKey: "server-a", attemptID: "con_a" },
    ])
    expect(step(disposed.state, { type: "status.refresh", verify: true }).state).toBe(disposed.state)
  })
})
