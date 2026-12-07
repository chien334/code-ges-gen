#!/usr/bin/env bun

import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

const MODEL_ID = "codevista-mock-local"

const HELP_TEXT = `Usage: bun script/smoke-local-llm.ts [options]

Deterministic local-only mock LLM HTTP server (127.0.0.1) for offline smoke tests.

Options:
  --serve          Start server on 127.0.0.1 and keep listening
  --port=N         Port to bind (default: 0 for ephemeral port)
  --self-test      Start ephemeral server, verify all endpoints, and exit
  --help           Show this help message
`

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((part) => {
      if (typeof part === "string") return part
      if (isRecord(part) && typeof part.text === "string") return part.text
      return ""
    })
    .filter((text) => text.length > 0)
    .join(" ")
}

function extractLastUserMessage(body: JsonRecord): string {
  if (Array.isArray(body.messages)) {
    const userMessages = body.messages
      .filter((msg): msg is JsonRecord => isRecord(msg) && msg.role === "user")
      .map((msg) => extractTextContent(msg.content))
      .filter((text) => text.length > 0)
    if (userMessages.length > 0) return userMessages[userMessages.length - 1]
  }
  if (typeof body.input === "string" && body.input.length > 0) return body.input
  if (Array.isArray(body.input)) {
    const texts = body.input
      .map((item) => {
        if (typeof item === "string") return item
        if (isRecord(item)) return extractTextContent(item.content)
        return ""
      })
      .filter((text) => text.length > 0)
    if (texts.length > 0) return texts[texts.length - 1]
  }
  return "ping"
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function parseJsonBody(raw: string): JsonRecord {
  if (!raw.trim()) return {}
  const parsed: unknown = JSON.parse(raw)
  return isRecord(parsed) ? parsed : {}
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  const data = JSON.stringify(payload)
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(data),
  })
  res.end(data)
}

function handleChatCompletions(res: ServerResponse, body: JsonRecord) {
  const model = typeof body.model === "string" && body.model.length > 0 ? body.model : MODEL_ID
  const reply = `CodeVista local mock reply: ${extractLastUserMessage(body)}`
  const created = Math.floor(Date.now() / 1000)

  if (body.stream === true) {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    })
    const roleChunk = {
      id: "chatcmpl-codevista-mock",
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
    }
    const contentChunk = {
      id: "chatcmpl-codevista-mock",
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { content: reply }, finish_reason: null }],
    }
    const doneChunk = {
      id: "chatcmpl-codevista-mock",
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    }
    res.write(`data: ${JSON.stringify(roleChunk)}\n\n`)
    res.write(`data: ${JSON.stringify(contentChunk)}\n\n`)
    res.write(`data: ${JSON.stringify(doneChunk)}\n\n`)
    res.write("data: [DONE]\n\n")
    res.end()
    return
  }

  sendJson(res, 200, {
    id: "chatcmpl-codevista-mock",
    object: "chat.completion",
    created,
    model,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: reply },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
  })
}

function handleResponses(res: ServerResponse, body: JsonRecord) {
  const model = typeof body.model === "string" && body.model.length > 0 ? body.model : MODEL_ID
  const reply = `CodeVista local mock reply: ${extractLastUserMessage(body)}`
  sendJson(res, 200, {
    id: "resp-codevista-mock",
    object: "response",
    status: "completed",
    model,
    output_text: reply,
    output: [
      {
        id: "msg-codevista-mock",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: reply, annotations: [] }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
  })
}

function handleMessages(res: ServerResponse, body: JsonRecord) {
  const model = typeof body.model === "string" && body.model.length > 0 ? body.model : MODEL_ID
  const reply = `CodeVista local mock reply: ${extractLastUserMessage(body)}`
  sendJson(res, 200, {
    id: "msg-codevista-mock",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text: reply }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  })
}

function startMockServer(port: number) {
  const server = createServer(async (req, res) => {
    const method = req.method ?? "GET"
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, { ok: true })
      return
    }

    if (method === "GET" && pathname === "/v1/models") {
      sendJson(res, 200, {
        object: "list",
        data: [
          {
            id: MODEL_ID,
            object: "model",
            created: 1700000000,
            owned_by: "codevista-local",
          },
        ],
      })
      return
    }

    if (method === "POST" && pathname === "/v1/chat/completions") {
      const body = parseJsonBody(await readBody(req))
      handleChatCompletions(res, body)
      return
    }

    if (method === "POST" && pathname === "/v1/responses") {
      const body = parseJsonBody(await readBody(req))
      handleResponses(res, body)
      return
    }

    if (method === "POST" && pathname === "/v1/messages") {
      const body = parseJsonBody(await readBody(req))
      handleMessages(res, body)
      return
    }

    sendJson(res, 404, { error: { message: `Unknown route: ${method} ${pathname}` } })
  })

  return new Promise<{ server: typeof server; url: string; close: () => Promise<void> }>(
    (resolve, reject) => {
      server.once("error", reject)
      server.listen(port, "127.0.0.1", () => {
        const address = server.address() as AddressInfo
        const url = `http://127.0.0.1:${address.port}`
        const close = () =>
          new Promise<void>((done) => {
            server.close(() => done())
          })
        resolve({ server, url, close })
      })
    },
  )
}

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`Self-test assertion failed: ${message}`)
}

async function runSelfTest() {
  const instance = await startMockServer(0)
  const base = instance.url

  try {
    const healthRes = await fetch(`${base}/health`)
    assert(healthRes.status === 200, "GET /health status 200")
    const health = (await healthRes.json()) as { ok?: boolean }
    assert(health.ok === true, "GET /health body.ok === true")

    const modelsRes = await fetch(`${base}/v1/models`)
    assert(modelsRes.status === 200, "GET /v1/models status 200")
    const models = (await modelsRes.json()) as { data?: Array<{ id?: string }> }
    assert(models.data?.[0]?.id === MODEL_ID, "GET /v1/models returns codevista-mock-local")

    const chatRes = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL_ID,
        messages: [{ role: "user", content: "hello offline" }],
      }),
    })
    assert(chatRes.status === 200, "POST /v1/chat/completions status 200")
    const chat = (await chatRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    assert(
      chat.choices?.[0]?.message?.content === "CodeVista local mock reply: hello offline",
      "POST /v1/chat/completions deterministic reply",
    )

    const streamRes = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL_ID,
        stream: true,
        messages: [{ role: "user", content: "stream check" }],
      }),
    })
    assert(streamRes.status === 200, "POST /v1/chat/completions (stream) status 200")
    const streamText = await streamRes.text()
    assert(
      streamText.includes("CodeVista local mock reply: stream check"),
      "SSE stream contains expected reply",
    )
    assert(streamText.includes("data: [DONE]"), "SSE stream terminates with [DONE]")

    const responsesRes = await fetch(`${base}/v1/responses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL_ID, input: "responses check" }),
    })
    assert(responsesRes.status === 200, "POST /v1/responses status 200")
    const responsesBody = (await responsesRes.json()) as { output_text?: string }
    assert(
      responsesBody.output_text === "CodeVista local mock reply: responses check",
      "POST /v1/responses deterministic reply",
    )

    const messagesRes = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL_ID,
        messages: [{ role: "user", content: "anthropic check" }],
      }),
    })
    assert(messagesRes.status === 200, "POST /v1/messages status 200")
    const messagesBody = (await messagesRes.json()) as {
      content?: Array<{ text?: string }>
    }
    assert(
      messagesBody.content?.[0]?.text === "CodeVista local mock reply: anthropic check",
      "POST /v1/messages deterministic reply",
    )

    console.log(`PASS: all 6 local mock LLM endpoints verified against ${base}`)
  } finally {
    await instance.close()
  }
}

function parsePort(args: readonly string[]): number {
  const portArg = args.find((arg) => arg.startsWith("--port="))
  if (!portArg) return 0
  const parsed = Number.parseInt(portArg.slice("--port=".length), 10)
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(`Invalid --port value: ${portArg}`)
  }
  return parsed
}

async function main() {
  const args = Bun.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) {
    console.log(HELP_TEXT.trimEnd())
    process.exit(0)
  }

  if (args.includes("--self-test")) {
    await runSelfTest()
    process.exit(0)
  }

  const port = parsePort(args)
  const instance = await startMockServer(port)
  const sampleConfig = {
    provider: {
      "local-mock": {
        npm: "@ai-sdk/openai-compatible",
        options: {
          baseURL: `${instance.url}/v1`,
          apiKey: "local-mock-key",
        },
        models: {
          [MODEL_ID]: { name: "CodeVista Local Mock" },
        },
      },
    },
  }

  console.log(`MOCK_LLM_URL=${instance.url}`)
  console.log("Sample codevista.json snippet:")
  console.log(JSON.stringify(sampleConfig, null, 2))

  if (!args.includes("--serve")) {
    console.log("Tip: pass --serve to keep listening or --self-test to run verification.")
  }

  process.on("SIGINT", async () => {
    await instance.close()
    process.exit(0)
  })
  process.on("SIGTERM", async () => {
    await instance.close()
    process.exit(0)
  })
}

await main()
