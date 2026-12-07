import type { GatewayStatus, IntegrationAttempt } from "@codevista/client/promise"
import type { RedirectPasteError } from "@codevista/ui/redirect-paste"

export const GATEWAY_INTEGRATION_ID = "codevista-gateway"

export const GATEWAY_OAUTH_BROWSER_METHOD = "browser"

export const GATEWAY_OAUTH_DEVICE_METHOD = "device"

export const GATEWAY_POLL_INTERVAL_MS = 1_500

export const GATEWAY_COPY_RESET_MS = 2_000

export type GatewayAuthMethod = typeof GATEWAY_OAUTH_BROWSER_METHOD | typeof GATEWAY_OAUTH_DEVICE_METHOD

export type GatewayAuthReason = NonNullable<GatewayStatus["reason"]>

export type GatewayFlowError =
  | { readonly kind: "server"; readonly message: string }
  | { readonly kind: "expired" }
  | { readonly kind: "invalid_url" }

export type GatewayPasteState =
  | { readonly kind: "closed"; readonly value: string }
  | { readonly kind: "editing"; readonly value: string; readonly error?: RedirectPasteError }
  | { readonly kind: "submitting"; readonly value: string; readonly submitSeq: number }
  | { readonly kind: "accepted"; readonly value: string }

export type GatewayOAuthFlow =
  | { readonly kind: "idle"; readonly seq: number; readonly error?: GatewayFlowError }
  | { readonly kind: "starting"; readonly seq: number; readonly method: GatewayAuthMethod }
  | {
      readonly kind: "waiting-browser"
      readonly seq: number
      readonly authorization: IntegrationAttempt
      readonly safeUrl: string
      readonly browserFailed: boolean
      readonly allowPaste: boolean
      readonly paste: GatewayPasteState
      readonly pollSeq: number
    }
  | {
      readonly kind: "waiting-device"
      readonly seq: number
      readonly authorization: IntegrationAttempt
      readonly safeUrl: string
      readonly userCode: string | undefined
      readonly copiedSeq: number | undefined
      readonly pollSeq: number
    }

export type GatewayStatusOperation =
  | { readonly kind: "idle"; readonly seq: number }
  | { readonly kind: "loading"; readonly seq: number; readonly verify: boolean }
  | { readonly kind: "logging-out"; readonly seq: number }

export type GatewayAuthState =
  | {
      readonly phase: "active"
      readonly serverKey: string | undefined
      readonly status: GatewayStatus | undefined
      readonly statusError: string | undefined
      readonly statusOp: GatewayStatusOperation
      readonly flow: GatewayOAuthFlow
      readonly copySeq: number
    }
  | { readonly phase: "disposed" }

export type GatewayPollOutcome =
  | { readonly kind: "pending" }
  | { readonly kind: "complete" }
  | { readonly kind: "expired" }
  | { readonly kind: "failed"; readonly message: string }

export type GatewayAuthEvent =
  | { readonly type: "server.changed"; readonly serverKey: string | undefined }
  | { readonly type: "status.refresh"; readonly verify: boolean }
  | { readonly type: "status.loaded"; readonly seq: number; readonly status: GatewayStatus }
  | { readonly type: "status.failed"; readonly seq: number; readonly error: string }
  | { readonly type: "event.auth_required"; readonly reason: GatewayAuthReason; readonly brokerUrl?: string }
  | { readonly type: "event.status_changed"; readonly authenticated: boolean; readonly reason?: GatewayAuthReason }
  | { readonly type: "event.credential_updated" }
  | { readonly type: "oauth.start"; readonly method: GatewayAuthMethod }
  | {
      readonly type: "oauth.started"
      readonly seq: number
      readonly method: GatewayAuthMethod
      readonly authorization: IntegrationAttempt
    }
  | { readonly type: "oauth.start.failed"; readonly seq: number; readonly error: string }
  | { readonly type: "browser.opened"; readonly seq: number; readonly opened: boolean }
  | { readonly type: "browser.reopen" }
  | { readonly type: "poll.due"; readonly seq: number; readonly pollSeq: number }
  | { readonly type: "poll.result"; readonly seq: number; readonly pollSeq: number; readonly outcome: GatewayPollOutcome }
  | { readonly type: "paste.toggled"; readonly open: boolean }
  | { readonly type: "paste.changed"; readonly value: string }
  | { readonly type: "paste.submitted" }
  | { readonly type: "paste.accepted"; readonly seq: number; readonly submitSeq: number }
  | { readonly type: "paste.rejected"; readonly seq: number; readonly submitSeq: number; readonly message: string }
  | { readonly type: "code.copy" }
  | { readonly type: "code.copied"; readonly seq: number; readonly copySeq: number; readonly copied: boolean }
  | { readonly type: "code.copy.reset"; readonly seq: number; readonly copySeq: number }
  | { readonly type: "oauth.cancel" }
  | { readonly type: "logout.requested" }
  | { readonly type: "logout.succeeded"; readonly seq: number }
  | { readonly type: "logout.failed"; readonly seq: number; readonly error: string }
  | { readonly type: "disposed" }

export type GatewayAuthEffect =
  | { readonly type: "status.fetch"; readonly serverKey: string; readonly seq: number; readonly verify: boolean }
  | { readonly type: "oauth.connect"; readonly serverKey: string; readonly seq: number; readonly method: GatewayAuthMethod }
  | { readonly type: "oauth.poll"; readonly serverKey: string; readonly seq: number; readonly pollSeq: number; readonly attemptID: string }
  | {
      readonly type: "oauth.paste"
      readonly serverKey: string
      readonly seq: number
      readonly submitSeq: number
      readonly attemptID: string
      readonly code: string
    }
  | { readonly type: "oauth.cancel"; readonly serverKey: string; readonly attemptID: string }
  | { readonly type: "browser.open"; readonly seq: number; readonly url: string; readonly trackFailure: boolean }
  | { readonly type: "poll.schedule"; readonly seq: number; readonly pollSeq: number; readonly delayMs: number }
  | { readonly type: "poll.stop" }
  | { readonly type: "clipboard.write"; readonly seq: number; readonly copySeq: number; readonly text: string }
  | { readonly type: "copy.timer.schedule"; readonly seq: number; readonly copySeq: number; readonly delayMs: number }
  | { readonly type: "copy.timer.stop" }
  | { readonly type: "logout.run"; readonly serverKey: string; readonly seq: number }

export type GatewayTransitionResult = {
  readonly state: GatewayAuthState
  readonly effects: readonly GatewayAuthEffect[]
}

const NO_EFFECTS: readonly GatewayAuthEffect[] = []

const DISPOSED_STATE: GatewayAuthState = { phase: "disposed" }

/** Validates that a URL is strictly `http:` or `https:` and returns its normalized href. */
export function parseSafeHttpUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()

  if (!trimmed) return undefined
  const parsed = URL.parse(trimmed)

  if (!parsed) return undefined

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined

  return parsed.href
}

/** Extracts the RFC 8628 user code from a device-code OAuth attempt URL or instruction text. */
export function extractDeviceUserCode(authorization: Pick<IntegrationAttempt, "url" | "instructions">): string | undefined {
  const parsed = URL.parse(authorization.url.trim())
  const queryCode = parsed?.searchParams.get("user_code")?.trim()

  if (queryCode) return queryCode

  const instructions = authorization.instructions

  if (!instructions.includes(":")) return undefined
  const trailing = instructions.split(":").pop()?.trim()

  return trailing || undefined
}

/** Returns true only when the server enforces gateway sign-in and the user is not currently authenticated. */
export function isGatewayLocked(status: GatewayStatus | undefined): boolean {
  return Boolean(status && status.configured && status.requireAuth && !status.authenticated)
}

export function createGatewayAuthState(): GatewayAuthState {
  return {
    phase: "active",
    serverKey: undefined,
    status: undefined,
    statusError: undefined,
    statusOp: { kind: "idle", seq: 0 },
    flow: { kind: "idle", seq: 0 },
    copySeq: 0,
  }
}

function same(state: GatewayAuthState): GatewayTransitionResult {
  return { state, effects: NO_EFFECTS }
}

function activeAttemptID(flow: GatewayOAuthFlow): string | undefined {
  if (flow.kind === "waiting-browser" || flow.kind === "waiting-device") return flow.authorization.attemptID

  return undefined
}

function cancelEffects(serverKey: string | undefined, flow: GatewayOAuthFlow): GatewayAuthEffect[] {
  const effects: GatewayAuthEffect[] = []

  if (flow.kind === "waiting-browser" || flow.kind === "waiting-device") {
    effects.push({ type: "poll.stop" })
  }

  if (flow.kind === "waiting-device" && flow.copiedSeq !== undefined) {
    effects.push({ type: "copy.timer.stop" })
  }

  const attemptID = activeAttemptID(flow)

  if (serverKey && attemptID) {
    effects.push({ type: "oauth.cancel", serverKey, attemptID })
  }

  return effects
}

function stopTimerEffects(flow: GatewayOAuthFlow): GatewayAuthEffect[] {
  const effects: GatewayAuthEffect[] = []

  if (flow.kind === "waiting-browser" || flow.kind === "waiting-device") {
    effects.push({ type: "poll.stop" })
  }

  if (flow.kind === "waiting-device" && flow.copiedSeq !== undefined) {
    effects.push({ type: "copy.timer.stop" })
  }

  return effects
}

function requestStatusFetch(
  state: Extract<GatewayAuthState, { phase: "active" }>,
  verify: boolean,
  extraEffects: readonly GatewayAuthEffect[] = NO_EFFECTS,
  patch?: {
    readonly status?: GatewayStatus | undefined
    readonly flow?: GatewayOAuthFlow
    readonly statusError?: string | undefined
  },
): GatewayTransitionResult {
  if (!state.serverKey) {
    const nextState: GatewayAuthState = patch
      ? {
          ...state,
          status: "status" in patch ? patch.status : state.status,
          flow: patch.flow ?? state.flow,
          statusError: "statusError" in patch ? patch.statusError : state.statusError,
        }
      : state

    return { state: nextState, effects: extraEffects }
  }

  const seq = state.statusOp.seq + 1

  const nextState: GatewayAuthState = {
    ...state,
    status: patch && "status" in patch ? patch.status : state.status,
    flow: patch?.flow ?? state.flow,
    statusError: patch && "statusError" in patch ? patch.statusError : verify ? undefined : state.statusError,
    statusOp: { kind: "loading", seq, verify },
  }

  return {
    state: nextState,
    effects: [...extraEffects, { type: "status.fetch", serverKey: state.serverKey, seq, verify }],
  }
}

export function transitionGatewayAuth(state: GatewayAuthState, event: GatewayAuthEvent): GatewayTransitionResult {
  if (state.phase === "disposed") return same(state)

  if (event.type === "disposed") {
    return {
      state: DISPOSED_STATE,
      effects: cancelEffects(state.serverKey, state.flow),
    }
  }

  if (event.type === "server.changed") {
    if (event.serverKey === state.serverKey) return same(state)

    const cleanup = cancelEffects(state.serverKey, state.flow)
    const nextFlowSeq = state.flow.seq + 1

    const base: Extract<GatewayAuthState, { phase: "active" }> = {
      phase: "active",
      serverKey: event.serverKey,
      status: undefined,
      statusError: undefined,
      statusOp: { kind: "idle", seq: state.statusOp.seq + 1 },
      flow: { kind: "idle", seq: nextFlowSeq },
      copySeq: state.copySeq + 1,
    }

    if (!event.serverKey) return { state: base, effects: cleanup }

    return requestStatusFetch(base, false, cleanup)
  }

  if (event.type === "status.refresh") {
    if (!state.serverKey) return same(state)

    if (state.statusOp.kind === "logging-out") return same(state)

    if (state.statusOp.kind === "loading" && state.statusOp.verify === event.verify) return same(state)

    return requestStatusFetch(state, event.verify)
  }

  if (event.type === "status.loaded") {
    if (state.statusOp.kind !== "loading" || state.statusOp.seq !== event.seq) return same(state)

    const unlocked = !isGatewayLocked(event.status)
    const effects = unlocked ? stopTimerEffects(state.flow) : NO_EFFECTS

    const nextFlow: GatewayOAuthFlow = unlocked
      ? { kind: "idle", seq: state.flow.seq + 1 }
      : state.flow

    return {
      state: {
        ...state,
        status: event.status,
        statusError: undefined,
        statusOp: { kind: "idle", seq: state.statusOp.seq },
        flow: nextFlow,
      },
      effects,
    }
  }

  if (event.type === "status.failed") {
    if (state.statusOp.kind !== "loading" || state.statusOp.seq !== event.seq) return same(state)

    return {
      state: {
        ...state,
        statusError: state.statusOp.verify ? event.error : state.statusError,
        statusOp: { kind: "idle", seq: state.statusOp.seq },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "event.auth_required") {
    const nextStatus: GatewayStatus | undefined = state.status
      ? {
          ...state.status,
          authenticated: false,
          reason: event.reason,
          brokerBaseUrl: event.brokerUrl ?? state.status.brokerBaseUrl,
        }
      : undefined

    return requestStatusFetch(state, false, NO_EFFECTS, { status: nextStatus })
  }

  if (event.type === "event.status_changed") {
    if (!state.status) return requestStatusFetch(state, false)

    if (event.authenticated) {
      const nextStatus: GatewayStatus = {
        ...state.status,
        authenticated: true,
        reason: undefined,
      }

      const timers = stopTimerEffects(state.flow)

      return requestStatusFetch(state, false, timers, {
        status: nextStatus,
        statusError: undefined,
        flow: { kind: "idle", seq: state.flow.seq + 1 },
      })
    }

    const nextStatus: GatewayStatus = {
      ...state.status,
      authenticated: false,
      reason: event.reason ?? state.status.reason,
    }

    return requestStatusFetch(state, false, NO_EFFECTS, { status: nextStatus })
  }

  if (event.type === "event.credential_updated") {
    return requestStatusFetch(state, false)
  }

  if (event.type === "oauth.start") {
    if (!state.serverKey) return same(state)

    if (state.flow.kind === "starting" && state.flow.method === event.method) return same(state)

    const cleanup = cancelEffects(state.serverKey, state.flow)
    const seq = state.flow.seq + 1

    return {
      state: {
        ...state,
        statusError: undefined,
        flow: { kind: "starting", seq, method: event.method },
      },
      effects: [...cleanup, { type: "oauth.connect", serverKey: state.serverKey, seq, method: event.method }],
    }
  }

  if (event.type === "oauth.started") {
    if (state.flow.kind !== "starting" || state.flow.seq !== event.seq) {
      // Cancel orphaned server-side attempts when the user already cancelled or restarted.
      if (!state.serverKey) return same(state)

      return {
        state,
        effects: [{ type: "oauth.cancel", serverKey: state.serverKey, attemptID: event.authorization.attemptID }],
      }
    }

    const safeUrl = parseSafeHttpUrl(event.authorization.url)

    if (!safeUrl) {
      const cancel: GatewayAuthEffect[] = state.serverKey
        ? [{ type: "oauth.cancel", serverKey: state.serverKey, attemptID: event.authorization.attemptID }]
        : []

      return {
        state: {
          ...state,
          flow: { kind: "idle", seq: event.seq + 1, error: { kind: "invalid_url" } },
        },
        effects: cancel,
      }
    }

    if (event.method === GATEWAY_OAUTH_BROWSER_METHOD) {
      return {
        state: {
          ...state,
          flow: {
            kind: "waiting-browser",
            seq: event.seq,
            authorization: event.authorization,
            safeUrl,
            browserFailed: false,
            allowPaste: event.authorization.paste === true,
            paste: { kind: "closed", value: "" },
            pollSeq: 1,
          },
        },
        effects: [
          { type: "browser.open", seq: event.seq, url: safeUrl, trackFailure: true },
          { type: "poll.schedule", seq: event.seq, pollSeq: 1, delayMs: GATEWAY_POLL_INTERVAL_MS },
        ],
      }
    }

    return {
      state: {
        ...state,
        flow: {
          kind: "waiting-device",
          seq: event.seq,
          authorization: event.authorization,
          safeUrl,
          userCode: extractDeviceUserCode(event.authorization),
          copiedSeq: undefined,
          pollSeq: 1,
        },
      },
      effects: [{ type: "poll.schedule", seq: event.seq, pollSeq: 1, delayMs: GATEWAY_POLL_INTERVAL_MS }],
    }
  }

  if (event.type === "oauth.start.failed") {
    if (state.flow.kind !== "starting" || state.flow.seq !== event.seq) return same(state)

    return {
      state: {
        ...state,
        flow: { kind: "idle", seq: event.seq + 1, error: { kind: "server", message: event.error } },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "browser.opened") {
    if (state.flow.kind !== "waiting-browser" || state.flow.seq !== event.seq) return same(state)

    const browserFailed = !event.opened

    const nextPaste: GatewayPasteState =
      browserFailed && state.flow.allowPaste && state.flow.paste.kind === "closed"
        ? { kind: "editing", value: state.flow.paste.value }
        : state.flow.paste

    return {
      state: {
        ...state,
        flow: { ...state.flow, browserFailed, paste: nextPaste },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "browser.reopen") {
    if (state.flow.kind === "waiting-browser") {
      return {
        state,
        effects: [{ type: "browser.open", seq: state.flow.seq, url: state.flow.safeUrl, trackFailure: true }],
      }
    }

    if (state.flow.kind === "waiting-device") {
      return {
        state,
        effects: [{ type: "browser.open", seq: state.flow.seq, url: state.flow.safeUrl, trackFailure: false }],
      }
    }

    return same(state)
  }

  if (event.type === "poll.due") {
    if (!state.serverKey) return same(state)

    if (state.flow.kind !== "waiting-browser" && state.flow.kind !== "waiting-device") return same(state)

    if (state.flow.seq !== event.seq || state.flow.pollSeq !== event.pollSeq) return same(state)

    return {
      state,
      effects: [
        {
          type: "oauth.poll",
          serverKey: state.serverKey,
          seq: state.flow.seq,
          pollSeq: state.flow.pollSeq,
          attemptID: state.flow.authorization.attemptID,
        },
      ],
    }
  }

  if (event.type === "poll.result") {
    if (state.flow.kind !== "waiting-browser" && state.flow.kind !== "waiting-device") return same(state)

    if (state.flow.seq !== event.seq || state.flow.pollSeq !== event.pollSeq) return same(state)

    if (event.outcome.kind === "pending") {
      const nextPollSeq = state.flow.pollSeq + 1

      return {
        state: {
          ...state,
          flow: { ...state.flow, pollSeq: nextPollSeq },
        },
        effects: [
          { type: "poll.schedule", seq: state.flow.seq, pollSeq: nextPollSeq, delayMs: GATEWAY_POLL_INTERVAL_MS },
        ],
      }
    }

    const timers = stopTimerEffects(state.flow)

    if (event.outcome.kind === "complete") {
      return requestStatusFetch(state, false, timers, {
        statusError: undefined,
        flow: { kind: "idle", seq: state.flow.seq + 1 },
      })
    }

    const error: GatewayFlowError =
      event.outcome.kind === "expired"
        ? { kind: "expired" }
        : { kind: "server", message: event.outcome.message }

    return {
      state: {
        ...state,
        flow: { kind: "idle", seq: state.flow.seq + 1, error },
      },
      effects: timers,
    }
  }

  if (event.type === "paste.toggled") {
    if (state.flow.kind !== "waiting-browser" || !state.flow.allowPaste) return same(state)

    if (state.flow.paste.kind === "submitting" || state.flow.paste.kind === "accepted") return same(state)

    const nextPaste: GatewayPasteState = event.open
      ? { kind: "editing", value: state.flow.paste.value }
      : { kind: "closed", value: state.flow.paste.value }

    return {
      state: {
        ...state,
        flow: { ...state.flow, paste: nextPaste },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "paste.changed") {
    if (state.flow.kind !== "waiting-browser" || state.flow.paste.kind !== "editing") return same(state)

    return {
      state: {
        ...state,
        flow: { ...state.flow, paste: { kind: "editing", value: event.value } },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "paste.submitted") {
    if (!state.serverKey || state.flow.kind !== "waiting-browser" || state.flow.paste.kind !== "editing") {
      return same(state)
    }

    const trimmed = state.flow.paste.value.trim()

    if (!trimmed) {
      return {
        state: {
          ...state,
          flow: {
            ...state.flow,
            paste: { kind: "editing", value: state.flow.paste.value, error: { type: "required" } },
          },
        },
        effects: NO_EFFECTS,
      }
    }

    const submitSeq = state.flow.pollSeq + 1

    return {
      state: {
        ...state,
        flow: {
          ...state.flow,
          paste: { kind: "submitting", value: trimmed, submitSeq },
        },
      },
      effects: [
        {
          type: "oauth.paste",
          serverKey: state.serverKey,
          seq: state.flow.seq,
          submitSeq,
          attemptID: state.flow.authorization.attemptID,
          code: trimmed,
        },
      ],
    }
  }

  if (event.type === "paste.accepted") {
    if (
      state.flow.kind !== "waiting-browser" ||
      state.flow.seq !== event.seq ||
      state.flow.paste.kind !== "submitting" ||
      state.flow.paste.submitSeq !== event.submitSeq
    ) {
      return same(state)
    }

    const nextPollSeq = state.flow.pollSeq + 1

    return {
      state: {
        ...state,
        flow: {
          ...state.flow,
          pollSeq: nextPollSeq,
          paste: { kind: "accepted", value: state.flow.paste.value },
        },
      },
      effects: [
        { type: "poll.stop" },
        { type: "poll.schedule", seq: state.flow.seq, pollSeq: nextPollSeq, delayMs: 250 },
      ],
    }
  }

  if (event.type === "paste.rejected") {
    if (
      state.flow.kind !== "waiting-browser" ||
      state.flow.seq !== event.seq ||
      state.flow.paste.kind !== "submitting" ||
      state.flow.paste.submitSeq !== event.submitSeq
    ) {
      return same(state)
    }

    return {
      state: {
        ...state,
        flow: {
          ...state.flow,
          paste: {
            kind: "editing",
            value: state.flow.paste.value,
            error: { type: "rejected", message: event.message },
          },
        },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "code.copy") {
    if (state.flow.kind !== "waiting-device" || !state.flow.userCode) return same(state)

    const copySeq = state.copySeq + 1

    return {
      state: { ...state, copySeq },
      effects: [{ type: "clipboard.write", seq: state.flow.seq, copySeq, text: state.flow.userCode }],
    }
  }

  if (event.type === "code.copied") {
    if (state.flow.kind !== "waiting-device" || state.flow.seq !== event.seq || state.copySeq !== event.copySeq) {
      return same(state)
    }

    if (!event.copied) return same(state)

    return {
      state: {
        ...state,
        flow: { ...state.flow, copiedSeq: event.copySeq },
      },
      effects: [{ type: "copy.timer.schedule", seq: event.seq, copySeq: event.copySeq, delayMs: GATEWAY_COPY_RESET_MS }],
    }
  }

  if (event.type === "code.copy.reset") {
    if (
      state.flow.kind !== "waiting-device" ||
      state.flow.seq !== event.seq ||
      state.flow.copiedSeq !== event.copySeq
    ) {
      return same(state)
    }

    return {
      state: {
        ...state,
        flow: { ...state.flow, copiedSeq: undefined },
      },
      effects: NO_EFFECTS,
    }
  }

  if (event.type === "oauth.cancel") {
    if (state.flow.kind === "idle") return same(state)

    const cleanup = cancelEffects(state.serverKey, state.flow)

    return {
      state: {
        ...state,
        flow: { kind: "idle", seq: state.flow.seq + 1 },
      },
      effects: cleanup,
    }
  }

  if (event.type === "logout.requested") {
    if (!state.serverKey || state.statusOp.kind === "logging-out") return same(state)

    const seq = state.statusOp.seq + 1
    const cleanup = cancelEffects(state.serverKey, state.flow)

    return {
      state: {
        ...state,
        statusError: undefined,
        statusOp: { kind: "logging-out", seq },
        flow: { kind: "idle", seq: state.flow.seq + 1 },
      },
      effects: [...cleanup, { type: "logout.run", serverKey: state.serverKey, seq }],
    }
  }

  if (event.type === "logout.succeeded") {
    if (state.statusOp.kind !== "logging-out" || state.statusOp.seq !== event.seq) return same(state)

    const nextStatus: GatewayStatus | undefined = state.status
      ? {
          ...state.status,
          authenticated: false,
          reason: "not_signed_in",
          user: undefined,
          credentialID: undefined,
          expiresAt: undefined,
        }
      : undefined

    return requestStatusFetch(state, false, NO_EFFECTS, { status: nextStatus, statusError: undefined })
  }

  if (event.type === "logout.failed") {
    if (state.statusOp.kind !== "logging-out" || state.statusOp.seq !== event.seq) return same(state)

    return {
      state: {
        ...state,
        statusError: event.error,
        statusOp: { kind: "idle", seq: state.statusOp.seq },
      },
      effects: NO_EFFECTS,
    }
  }

  return same(state)
}

export type GatewayAuthView = {
  readonly status: GatewayStatus | undefined
  readonly locked: boolean
  readonly configured: boolean
  readonly authenticated: boolean
  readonly allowDeviceFlow: boolean
  readonly reason: GatewayAuthReason
  readonly brokerUrl: string | undefined
  readonly apiUrl: string | undefined
  readonly verifying: boolean
  readonly loggingOut: boolean
  readonly statusError: string | undefined
  readonly flow: GatewayOAuthFlow
}

export function selectGatewayAuthView(state: GatewayAuthState): GatewayAuthView {
  if (state.phase === "disposed") {
    return {
      status: undefined,
      locked: false,
      configured: false,
      authenticated: false,
      allowDeviceFlow: true,
      reason: "not_signed_in",
      brokerUrl: undefined,
      apiUrl: undefined,
      verifying: false,
      loggingOut: false,
      statusError: undefined,
      flow: { kind: "idle", seq: 0 },
    }
  }

  const status = state.status

  return {
    status,
    locked: isGatewayLocked(status),
    configured: Boolean(status?.configured),
    authenticated: Boolean(status?.authenticated),
    allowDeviceFlow: status?.allowDeviceFlow !== false,
    reason: status?.reason ?? "not_signed_in",
    brokerUrl: status?.brokerBaseUrl,
    apiUrl: status?.apiBaseUrl,
    verifying: state.statusOp.kind === "loading" && state.statusOp.verify,
    loggingOut: state.statusOp.kind === "logging-out",
    statusError: state.statusError,
    flow: state.flow,
  }
}
