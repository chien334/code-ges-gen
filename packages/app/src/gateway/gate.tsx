import { writeClipboard } from "@codevista/session-ui/copy"
import { Button } from "@codevista/ui/button"
import { Icon } from "@codevista/ui/icon"
import { Loader } from "@codevista/ui/loader"
import { RedirectPasteForm } from "@codevista/ui/redirect-paste"
import type { GatewayStatus } from "@codevista/client/promise"
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Match,
  on,
  onCleanup,
  onMount,
  type ParentProps,
  Show,
  Switch,
  untrack,
  useContext,
} from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform, type Platform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { useCommand } from "@/shell/commands/command"
import { showToast } from "@/shell/notifications/toast"
import { useCurrentRoute } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import {
  createGatewayAuthState,
  GATEWAY_INTEGRATION_ID,
  GATEWAY_OAUTH_BROWSER_METHOD,
  GATEWAY_OAUTH_DEVICE_METHOD,
  type GatewayAuthEffect,
  type GatewayAuthEvent,
  type GatewayAuthReason,
  type GatewayAuthView,
  type GatewayFlowError,
  parseSafeHttpUrl,
  selectGatewayAuthView,
  transitionGatewayAuth,
} from "./machine"
import "./gate.css"

export type GatewayAuthContextValue = {
  readonly status: Accessor<GatewayStatus | undefined>
  readonly configured: Accessor<boolean>
  readonly authenticated: Accessor<boolean>
  readonly locked: Accessor<boolean>
  readonly verifying: Accessor<boolean>
  readonly loggingOut: Accessor<boolean>
  readonly refresh: (verify?: boolean) => void
  readonly logout: () => void
}

const GatewayAuthContext = createContext<GatewayAuthContextValue>()

/** Returns the active gateway auth context when mounted inside `GatewayAuthGate`, or `undefined` outside it. */
export function useGatewayAuth() {
  return useContext(GatewayAuthContext)
}

async function openValidatedExternalUrl(platform: Platform, rawUrl: string): Promise<boolean> {
  const safeUrl = parseSafeHttpUrl(rawUrl)

  if (!safeUrl) return false

  try {
    if (platform.openBrowser) return await platform.openBrowser(safeUrl)

    platform.openExternal(safeUrl)

    return true
  } catch {
    if (typeof window === "undefined") return false

    return window.open(safeUrl, "_blank", "noopener,noreferrer") !== null
  }
}

async function copyTextSafely(platform: Platform, text: string): Promise<boolean> {
  try {
    if (platform.writeClipboardText) {
      await platform.writeClipboardText(text)

      return true
    }

    return await writeClipboard(text)
  } catch {
    return false
  }
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function reasonTone(reason: GatewayAuthReason): "neutral" | "warning" | "danger" {
  if (reason === "revoked") return "danger"

  if (reason === "expired" || reason === "unreachable") return "warning"

  return "neutral"
}

function reasonKey(reason: GatewayAuthReason) {
  switch (reason) {
    case "not_signed_in":
      return "gateway.auth.reason.notSignedIn" as const
    case "expired":
      return "gateway.auth.reason.expired" as const
    case "revoked":
      return "gateway.auth.reason.revoked" as const
    case "unreachable":
      return "gateway.auth.reason.unreachable" as const
  }
}

function formatFlowError(error: GatewayFlowError, translate: ReturnType<typeof useLanguage>["t"]) {
  if (error.kind === "expired") return translate("gateway.auth.error.expired")

  if (error.kind === "invalid_url") return translate("gateway.auth.error.invalidUrl")

  return error.message
}

/**
 * Monitors `/api/gateway/status` and gateway SSE events for the active server.
 * When managed gateway auth is unconfigured, optional, or already authenticated, children render normally.
 */
export function GatewayAuthGate(props: ParentProps) {
  const servers = useServers()
  const global = useGlobal()
  const currentRoute = useCurrentRoute()
  const tabs = useTabs()
  const platform = usePlatform()
  const language = useLanguage()
  const command = useCommand()

  const [machine, setMachine] = createSignal(createGatewayAuthState())
  const view = createMemo(() => selectGatewayAuthView(machine()))

  const queue: GatewayAuthEvent[] = []
  let draining = false
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  const activeServerKey = createMemo(() => {
    const route = currentRoute()

    if (route.type === "session") return route.server

    if (route.type === "draft") {
      const draftTab = tabs.store.find((tab) => tab.type === "draft" && tab.draftID === route.draftID)

      if (draftTab?.type === "draft") return draftTab.server
    }

    const primary = servers.list.find(servers.current) ?? servers.visible[0] ?? servers.list[0]

    return primary ? ServerConnection.key(primary) : undefined
  })

  const activeCtx = createMemo(() => {
    const key = activeServerKey()

    return key ? global.serverCtx(key) : undefined
  })

  const apiForServer = (serverKey: string) => {
    const matched = global.servers.list().find((item) => ServerConnection.key(item) === serverKey)

    if (matched) return global.serverCtx(ServerConnection.key(matched))?.sdk.api

    return untrack(activeCtx)?.sdk.api
  }

  const dispatch = (event: GatewayAuthEvent) => {
    queue.push(event)

    if (draining) return
    draining = true

    try {
      while (queue.length > 0) {
        try {
          const result = transitionGatewayAuth(untrack(machine), queue[0])
          setMachine(result.state)
          result.effects.forEach((effect) => void Promise.try(() => run(effect)).catch(() => undefined))
        } finally {
          queue.shift()
        }
      }
    } finally {
      draining = false
    }
  }

  const run = (effect: GatewayAuthEffect) => {
    if (effect.type === "poll.stop") {
      clearTimeout(pollTimer)
      pollTimer = undefined

      return
    }

    if (effect.type === "poll.schedule") {
      clearTimeout(pollTimer)
      pollTimer = setTimeout(
        () => dispatch({ type: "poll.due", seq: effect.seq, pollSeq: effect.pollSeq }),
        effect.delayMs,
      )

      return
    }

    if (effect.type === "copy.timer.stop") {
      clearTimeout(copyTimer)
      copyTimer = undefined

      return
    }

    if (effect.type === "copy.timer.schedule") {
      clearTimeout(copyTimer)
      copyTimer = setTimeout(
        () => dispatch({ type: "code.copy.reset", seq: effect.seq, copySeq: effect.copySeq }),
        effect.delayMs,
      )

      return
    }

    if (effect.type === "browser.open") {
      void openValidatedExternalUrl(platform, effect.url).then((opened) => {
        if (effect.trackFailure) dispatch({ type: "browser.opened", seq: effect.seq, opened })
      })

      return
    }

    if (effect.type === "clipboard.write") {
      void copyTextSafely(platform, effect.text).then((copied) => {
        dispatch({ type: "code.copied", seq: effect.seq, copySeq: effect.copySeq, copied })

        if (copied) {
          showToast({
            variant: "success",
            icon: "circle-check",
            title: language.t("common.copied"),
            description: effect.text,
          })

          return
        }

        showToast({ variant: "error", title: language.t("provider.connect.copyFailed") })
      })

      return
    }

    const api = apiForServer(effect.serverKey)

    if (effect.type === "status.fetch") {
      if (!api) {
        dispatch({ type: "status.failed", seq: effect.seq, error: language.t("gateway.auth.error.refreshFailed") })

        return
      }

      void api.gateway.status(effect.verify ? { verify: true } : undefined).then(
        (status) => dispatch({ type: "status.loaded", seq: effect.seq, status }),
        (error) =>
          dispatch({
            type: "status.failed",
            seq: effect.seq,
            error: formatServerError(error, language.t, language.t("gateway.auth.error.refreshFailed")),
          }),
      )

      return
    }

    if (effect.type === "oauth.connect") {
      if (!api) {
        dispatch({ type: "oauth.start.failed", seq: effect.seq, error: language.t("gateway.auth.error.startFailed") })

        return
      }

      void api.integration.oauth.connect({ integrationID: GATEWAY_INTEGRATION_ID, methodID: effect.method }).then(
        (response) =>
          dispatch({
            type: "oauth.started",
            seq: effect.seq,
            method: effect.method,
            authorization: response.data,
          }),
        (error) =>
          dispatch({
            type: "oauth.start.failed",
            seq: effect.seq,
            error: formatServerError(error, language.t, language.t("gateway.auth.error.startFailed")),
          }),
      )

      return
    }

    if (effect.type === "oauth.poll") {
      if (!api) {
        dispatch({
          type: "poll.result",
          seq: effect.seq,
          pollSeq: effect.pollSeq,
          outcome: { kind: "failed", message: language.t("gateway.auth.error.pollFailed") },
        })

        return
      }

      void api.integration.oauth.status({ integrationID: GATEWAY_INTEGRATION_ID, attemptID: effect.attemptID }).then(
        (response) => {
          const result = response.data

          if (result.status === "pending") {
            return dispatch({
              type: "poll.result",
              seq: effect.seq,
              pollSeq: effect.pollSeq,
              outcome: { kind: "pending" },
            })
          }

          if (result.status === "complete") {
            return dispatch({
              type: "poll.result",
              seq: effect.seq,
              pollSeq: effect.pollSeq,
              outcome: { kind: "complete" },
            })
          }

          if (result.status === "expired") {
            return dispatch({
              type: "poll.result",
              seq: effect.seq,
              pollSeq: effect.pollSeq,
              outcome: { kind: "expired" },
            })
          }

          dispatch({
            type: "poll.result",
            seq: effect.seq,
            pollSeq: effect.pollSeq,
            outcome: { kind: "failed", message: result.message || language.t("gateway.auth.error.pollFailed") },
          })
        },
        (error) =>
          dispatch({
            type: "poll.result",
            seq: effect.seq,
            pollSeq: effect.pollSeq,
            outcome: {
              kind: "failed",
              message: formatServerError(error, language.t, language.t("gateway.auth.error.pollFailed")),
            },
          }),
      )

      return
    }

    if (effect.type === "oauth.paste") {
      if (!api) {
        dispatch({
          type: "paste.rejected",
          seq: effect.seq,
          submitSeq: effect.submitSeq,
          message: language.t("gateway.auth.error.submitFailed"),
        })

        return
      }

      void api.integration.oauth
        .complete({ integrationID: GATEWAY_INTEGRATION_ID, attemptID: effect.attemptID, code: effect.code })
        .then(
          () => dispatch({ type: "paste.accepted", seq: effect.seq, submitSeq: effect.submitSeq }),
          (error) =>
            dispatch({
              type: "paste.rejected",
              seq: effect.seq,
              submitSeq: effect.submitSeq,
              message: formatServerError(error, language.t, language.t("gateway.auth.error.submitFailed")),
            }),
        )

      return
    }

    if (effect.type === "oauth.cancel") {
      if (!api) return
      void api.integration.oauth
        .cancel({ integrationID: GATEWAY_INTEGRATION_ID, attemptID: effect.attemptID })
        .catch(() => undefined)

      return
    }

    if (effect.type === "logout.run") {
      if (!api) {
        dispatch({ type: "logout.failed", seq: effect.seq, error: language.t("gateway.auth.error.logoutFailed") })

        return
      }

      void api.gateway.logout().then(
        () => {
          dispatch({ type: "logout.succeeded", seq: effect.seq })
          showToast({
            variant: "success",
            icon: "circle-check",
            title: language.t("gateway.auth.account.signedOut"),
          })
        },
        (error) => {
          const message = formatServerError(error, language.t, language.t("gateway.auth.error.logoutFailed"))
          dispatch({ type: "logout.failed", seq: effect.seq, error: message })
          showToast({
            variant: "error",
            title: language.t("gateway.auth.error.logoutFailed"),
            description: message,
          })
        },
      )
    }
  }

  // Track active server controller and subscribe to its global gateway/credential SSE events.
  createEffect(
    on(
      () => {
        const key = activeServerKey()
        const ctx = activeCtx()

        return ctx && key ? { key, ctx } : undefined
      },
      (entry) => {
        if (!entry) {
          dispatch({ type: "server.changed", serverKey: undefined })

          return
        }

        dispatch({ type: "server.changed", serverKey: entry.key })

        const stopAuthRequired = entry.ctx.sdk.event.on("gateway.auth_required", (event) => {
          dispatch({
            type: "event.auth_required",
            reason: event.data.reason,
            brokerUrl: event.data.brokerUrl,
          })
        })

        const stopStatusChanged = entry.ctx.sdk.event.on("gateway.status_changed", (event) => {
          dispatch({
            type: "event.status_changed",
            authenticated: event.data.authenticated,
            reason: event.data.reason,
          })
        })

        const stopCredentialUpdated = entry.ctx.sdk.event.on("credential.updated", (event) => {
          if (event.data.integrationID !== GATEWAY_INTEGRATION_ID) return
          dispatch({ type: "event.credential_updated" })
        })

        onCleanup(() => {
          stopAuthRequired()
          stopStatusChanged()
          stopCredentialUpdated()
        })
      },
    ),
  )

  // Re-check gateway status whenever the event stream finishes connecting (e.g., slow sidecar boot or reconnect).
  createEffect(
    on(
      () => activeCtx()?.sdk.connection.status(),
      (connectionStatus, previous) => {
        if (connectionStatus === "connected" && previous !== "connected") {
          dispatch({ type: "status.refresh", verify: false })
        }
      },
      { defer: true },
    ),
  )

  // Suspend global app command shortcuts while the mandatory sign-in gate is visible.
  createEffect(() => {
    if (!view().locked) return
    onCleanup(command.suspend())
  })

  // Expose a subtle command palette sign-out action only when authenticated against a configured gateway.
  command.register("gateway-auth", () => {
    if (!view().configured || !view().authenticated) return []

    return [
      {
        id: "gateway.signOut",
        title: language.t("gateway.auth.account.signOutCommand"),
        category: language.t("command.category.settings"),
        onSelect: () => dispatch({ type: "logout.requested" }),
      },
    ]
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  const contextValue: GatewayAuthContextValue = {
    status: () => view().status,
    configured: () => view().configured,
    authenticated: () => view().authenticated,
    locked: () => view().locked,
    verifying: () => view().verifying,
    loggingOut: () => view().loggingOut,
    refresh: (verify = true) => dispatch({ type: "status.refresh", verify }),
    logout: () => dispatch({ type: "logout.requested" }),
  }

  return (
    <GatewayAuthContext.Provider value={contextValue}>
      <div
        class="flex flex-1 min-h-0 min-w-0 flex-col"
        inert={view().locked || undefined}
        aria-hidden={view().locked ? true : undefined}
      >
        {props.children}
      </div>
      <Show when={view().locked}>
        <GatewaySignInOverlay view={view} dispatch={dispatch} />
      </Show>
    </GatewayAuthContext.Provider>
  )
}

function GatewaySignInOverlay(props: { view: Accessor<GatewayAuthView>; dispatch: (event: GatewayAuthEvent) => void }) {
  const language = useLanguage()
  const titleID = createUniqueId()
  const descriptionID = createUniqueId()
  let cardRef: HTMLDivElement | undefined

  onMount(() => {
    cardRef?.focus({ preventScroll: true })
  })

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (props.view().flow.kind !== "idle") {
        event.preventDefault()
        props.dispatch({ type: "oauth.cancel" })
      }

      return
    }

    if (event.key !== "Tab" || !cardRef) return
    const focusables = Array.from(cardRef.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))

    if (focusables.length === 0) {
      event.preventDefault()
      cardRef.focus({ preventScroll: true })

      return
    }

    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const active = document.activeElement

    if (event.shiftKey) {
      if (active === first || active === cardRef || !cardRef.contains(active)) {
        event.preventDefault()
        last.focus({ preventScroll: true })
      }

      return
    }

    if (active === last || !cardRef.contains(active)) {
      event.preventDefault()
      first.focus({ preventScroll: true })
    }
  }

  const showApiEndpoint = createMemo(() => {
    const api = props.view().apiUrl
    const broker = props.view().brokerUrl

    return Boolean(api && api !== broker)
  })

  const flowErrorText = createMemo(() => {
    const flow = props.view().flow

    if (flow.kind === "idle" && flow.error) return formatFlowError(flow.error, language.t)

    return props.view().statusError
  })

  return (
    <div
      data-component="gateway-auth-overlay"
      data-floating-overlay=""
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleID}
      aria-describedby={descriptionID}
      onKeyDown={handleKeyDown}
    >
      <div ref={cardRef} class="gateway-auth-card" tabIndex={-1}>
        <header class="gateway-auth-header">
          <div class="gateway-auth-brand">
            <span class="gateway-auth-mark" aria-hidden="true">
              <Icon name="shield-lock" size="normal" />
            </span>
            <span class="gateway-auth-wordmark">CodeVista</span>
          </div>
          <h1 id={titleID}>{language.t("gateway.auth.title")}</h1>
          <p id={descriptionID} class="gateway-auth-subtitle">
            {language.t("gateway.auth.subtitle")}
          </p>
        </header>

        <div class="gateway-auth-reason" data-tone={reasonTone(props.view().reason)} role="status">
          <Icon
            name={props.view().reason === "not_signed_in" ? "lock" : "circle-ban-sign"}
            size="small"
            class="gateway-auth-reason-icon"
          />
          <span>{language.t(reasonKey(props.view().reason))}</span>
        </div>

        <Show when={props.view().brokerUrl || props.view().apiUrl}>
          <div class="gateway-auth-endpoints">
            <Show when={props.view().brokerUrl}>
              {(url) => (
                <div class="gateway-auth-endpoint-row">
                  <span class="gateway-auth-endpoint-label">{language.t("gateway.auth.endpoint.broker")}</span>
                  <span class="gateway-auth-endpoint-value" dir="ltr" title={url()}>
                    {url()}
                  </span>
                </div>
              )}
            </Show>
            <Show when={showApiEndpoint() ? props.view().apiUrl : undefined}>
              {(url) => (
                <div class="gateway-auth-endpoint-row">
                  <span class="gateway-auth-endpoint-label">{language.t("gateway.auth.endpoint.gateway")}</span>
                  <span class="gateway-auth-endpoint-value" dir="ltr" title={url()}>
                    {url()}
                  </span>
                </div>
              )}
            </Show>
          </div>
        </Show>

        <Switch>
          <Match when={props.view().flow.kind === "idle"}>
            <div class="gateway-auth-actions">
              <Button
                variant="contrast"
                size="large"
                icon="globe"
                data-action="gateway-sign-in-browser"
                onClick={() => props.dispatch({ type: "oauth.start", method: GATEWAY_OAUTH_BROWSER_METHOD })}
              >
                {language.t("gateway.auth.action.browser")}
              </Button>
              <Show when={props.view().allowDeviceFlow}>
                <Button
                  variant="neutral"
                  size="large"
                  icon="terminal"
                  data-action="gateway-sign-in-device"
                  onClick={() => props.dispatch({ type: "oauth.start", method: GATEWAY_OAUTH_DEVICE_METHOD })}
                >
                  {language.t("gateway.auth.action.device")}
                </Button>
              </Show>
            </div>
          </Match>

          <Match when={props.view().flow.kind === "starting" ? props.view().flow : undefined} keyed>
            {(flow) => (
              <div class="gateway-auth-panel">
                <div class="gateway-auth-waiting" role="status" aria-live="polite">
                  <Loader />
                  <div class="gateway-auth-waiting-text">
                    <span>
                      {language.t(
                        flow.kind === "starting" && flow.method === GATEWAY_OAUTH_DEVICE_METHOD
                          ? "gateway.auth.starting.device"
                          : "gateway.auth.starting.browser",
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </Match>

          <Match when={props.view().flow.kind === "waiting-browser" ? props.view().flow : undefined}>
            {(flow) => {
              const browserFlow = () => {
                const current = flow()

                return current.kind === "waiting-browser" ? current : undefined
              }

              const pasteOpen = () => {
                const current = browserFlow()

                return Boolean(current && current.paste.kind !== "closed")
              }

              const pasteError = () => {
                const paste = browserFlow()?.paste

                return paste?.kind === "editing" ? paste.error : undefined
              }

              return (
                <Show when={browserFlow()}>
                  {(current) => (
                    <div class="gateway-auth-panel">
                      <div class="gateway-auth-waiting" role="status" aria-live="polite">
                        <Loader />
                        <div class="gateway-auth-waiting-text">
                          <span>{language.t("gateway.auth.browser.waiting")}</span>
                          <p class="gateway-auth-hint">
                            {language.t(
                              current().browserFailed
                                ? "gateway.auth.browser.openFailed"
                                : "gateway.auth.browser.hint",
                            )}
                          </p>
                        </div>
                      </div>

                      <div class="gateway-auth-actions">
                        <Button
                          variant="neutral"
                          size="large"
                          icon="arrow-up-right"
                          data-action="gateway-reopen-browser"
                          onClick={() => props.dispatch({ type: "browser.reopen" })}
                        >
                          {language.t("gateway.auth.browser.openAgain")}
                        </Button>
                      </div>

                      <Show when={current().allowPaste}>
                        <div class="gateway-auth-paste-section">
                          <button
                            type="button"
                            class="gateway-auth-paste-toggle"
                            aria-expanded={pasteOpen()}
                            onClick={() => props.dispatch({ type: "paste.toggled", open: !pasteOpen() })}
                          >
                            <Icon
                              name="chevron-right"
                              size="small"
                              class="shrink-0 transition-transform"
                              classList={{ "rotate-90": pasteOpen() }}
                            />
                            <span>{language.t("gateway.auth.browser.pasteToggle")}</span>
                          </button>

                          <Show when={pasteOpen()}>
                            <p class="gateway-auth-hint">{language.t("gateway.auth.browser.pasteDescription")}</p>
                            <RedirectPasteForm
                              value={current().paste.value}
                              error={pasteError()}
                              locked={
                                current().paste.kind === "submitting" || current().paste.kind === "accepted"
                              }
                              submitting={current().paste.kind === "submitting"}
                              onInput={(value) => props.dispatch({ type: "paste.changed", value })}
                              onSubmit={() => props.dispatch({ type: "paste.submitted" })}
                            />
                            <Show when={current().paste.kind === "accepted"}>
                              <p class="gateway-auth-hint" role="status" aria-live="polite">
                                {language.t("gateway.auth.browser.pasteAccepted")}
                              </p>
                            </Show>
                          </Show>
                        </div>
                      </Show>
                    </div>
                  )}
                </Show>
              )
            }}
          </Match>

          <Match when={props.view().flow.kind === "waiting-device" ? props.view().flow : undefined}>
            {(flow) => {
              const deviceFlow = () => {
                const current = flow()

                return current.kind === "waiting-device" ? current : undefined
              }

              return (
                <Show when={deviceFlow()}>
                  {(current) => (
                    <div class="gateway-auth-panel">
                      <p class="gateway-auth-hint">{language.t("gateway.auth.device.instructions")}</p>

                      <Show when={current().userCode}>
                        {(code) => (
                          <div class="gateway-auth-code-box">
                            <code class="gateway-auth-code" dir="ltr" data-slot="gateway-device-code">
                              {code()}
                            </code>
                            <Button
                              variant="outline"
                              size="small"
                              icon={current().copiedSeq !== undefined ? "check" : "copy"}
                              data-action="gateway-copy-device-code"
                              onClick={() => props.dispatch({ type: "code.copy" })}
                            >
                              {language.t(
                                current().copiedSeq !== undefined ? "common.copied" : "gateway.auth.device.copyCode",
                              )}
                            </Button>
                          </div>
                        )}
                      </Show>

                      <div class="gateway-auth-actions">
                        <Button
                          variant="contrast"
                          size="large"
                          icon="arrow-up-right"
                          data-action="gateway-open-verification"
                          onClick={() => props.dispatch({ type: "browser.reopen" })}
                        >
                          {language.t("gateway.auth.device.openPage")}
                        </Button>
                      </div>

                      <div class="gateway-auth-waiting" role="status" aria-live="polite">
                        <Loader />
                        <div class="gateway-auth-waiting-text">
                          <span>{language.t("gateway.auth.device.waiting")}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </Show>
              )
            }}
          </Match>
        </Switch>

        <Show when={flowErrorText()}>
          {(message) => (
            <p class="gateway-auth-error" role="alert">
              {message()}
            </p>
          )}
        </Show>

        <footer class="gateway-auth-footer" data-single={props.view().flow.kind === "idle" ? "true" : undefined}>
          <Show when={props.view().flow.kind !== "idle"}>
            <Button
              variant="ghost-muted"
              size="normal"
              data-action="gateway-cancel-auth"
              onClick={() => props.dispatch({ type: "oauth.cancel" })}
            >
              {language.t("common.cancel")}
            </Button>
          </Show>
          <Button
            variant="ghost-muted"
            size="normal"
            icon={props.view().verifying ? undefined : "refresh"}
            disabled={props.view().verifying}
            aria-busy={props.view().verifying || undefined}
            data-action="gateway-refresh-status"
            onClick={() => props.dispatch({ type: "status.refresh", verify: true })}
          >
            <Show when={props.view().verifying}>
              <Loader width={14} height={14} />
            </Show>
            {language.t(
              props.view().verifying ? "gateway.auth.action.refreshing" : "gateway.auth.action.refresh",
            )}
          </Button>
        </footer>
      </div>
    </div>
  )
}

/**
 * Minimal account row rendered inside Settings > Preferences only when the active server
 * is configured for a managed CodeVista Gateway and the user is signed in.
 */
export function GatewayAccountSection() {
  const gateway = useGatewayAuth()
  const language = useLanguage()

  const activeStatus = createMemo(() => {
    const current = gateway?.status()

    if (!current || !current.configured || !current.authenticated) return undefined

    return current
  })

  const title = createMemo(() => {
    const user = activeStatus()?.user

    if (user?.name && user.email) return `${user.name} (${user.email})`

    return user?.email ?? language.t("gateway.auth.account.signedIn")
  })

  const description = createMemo(() => {
    const current = activeStatus()

    if (!current) return ""
    const parts: string[] = []

    if (current.user?.team) parts.push(current.user.team)

    const endpoint = current.brokerBaseUrl ?? current.apiBaseUrl

    if (endpoint) parts.push(endpoint)

    return parts.join(" · ")
  })

  return (
    <Show when={activeStatus()}>
      <section class="settings-section" aria-label={language.t("gateway.auth.account.section")}>
        <h3 class="settings-section-title">{language.t("gateway.auth.account.section")}</h3>
        <SettingsList>
          <SettingsRow title={title()} description={description()}>
            <Button
              variant="outline"
              size="small"
              disabled={gateway?.loggingOut()}
              aria-busy={gateway?.loggingOut() || undefined}
              data-action="gateway-sign-out"
              onClick={() => gateway?.logout()}
            >
              {language.t(
                gateway?.loggingOut() ? "gateway.auth.account.signingOut" : "gateway.auth.account.signOut",
              )}
            </Button>
          </SettingsRow>
        </SettingsList>
      </section>
    </Show>
  )
}
