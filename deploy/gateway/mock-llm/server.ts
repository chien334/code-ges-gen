/**
 * Lightweight internal OpenAI-compatible mock LLM server for E2E verification.
 *
 * Activated only with `docker compose --profile test up -d` and bound strictly
 * inside the internal Docker bridge network (port 9000). Echoes a snippet of
 * the incoming user message so E2E tests can prove secret masking applies to
 * BOTH prompts and assistant outputs in Langfuse and Postgres `masked_io_logs`.
 */

const PORT = Number(process.env.PORT ?? "9000")
const DEFAULT_MODEL = process.env.MOCK_MODEL_ID ?? "codevista-mock-echo"
const BOOT_TIMESTAMP = Math.floor(Date.now() / 1000)

interface ChatMessage {
  role?: string
  content?: string | Array<{ type?: string; text?: string }>
}

interface ChatCompletionRequest {
  model?: string
  messages?: ChatMessage[]
  stream?: boolean
  stream_options?: { include_usage?: boolean }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function flattenContent(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part.text === "string" ? part.text : ""))
      .filter(Boolean)
      .join("\n")
  }
  return ""
}

function estimateTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 1
  return Math.max(1, Math.ceil(trimmed.length / 4))
}

function buildEchoReply(messages: ChatMessage[]): {
  reply: string
  promptTokens: number
  completionTokens: number
} {
  const allText = messages.map((m) => flattenContent(m.content)).join("\n")
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  const rawSnippet = flattenContent(lastUser?.content ?? messages.at(-1)?.content ?? "")
  const snippet = rawSnippet.length > 512 ? `${rawSnippet.slice(0, 512)}...` : rawSnippet
  const reply = `Echo from internal mock-llm: ${snippet || "(empty prompt)"}`
  return {
    reply,
    promptTokens: estimateTokens(allText),
    completionTokens: estimateTokens(reply),
  }
}

function chunkString(text: string, size = 24): string[] {
  const parts: string[] = []
  for (let i = 0; i < text.length; i += size) {
    parts.push(text.slice(i, i + size))
  }
  return parts.length > 0 ? parts : [""]
}

const server = Bun.serve({
  hostname: "0.0.0.0",
  port: PORT,
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)

    if (req.method === "GET" && url.pathname === "/health") {
      return jsonResponse({ status: "ok", model: DEFAULT_MODEL })
    }

    if (req.method === "GET" && url.pathname === "/v1/models") {
      return jsonResponse({
        object: "list",
        data: [
          {
            id: DEFAULT_MODEL,
            object: "model",
            created: BOOT_TIMESTAMP,
            owned_by: "codevista-internal",
          },
        ],
      })
    }

    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      let body: ChatCompletionRequest
      try {
        body = (await req.json()) as ChatCompletionRequest
      } catch {
        return jsonResponse(
          { error: { message: "Invalid JSON request body", type: "invalid_request_error" } },
          400,
        )
      }

      const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : DEFAULT_MODEL
      const messages = Array.isArray(body.messages) ? body.messages : []
      const { reply, promptTokens, completionTokens } = buildEchoReply(messages)
      const totalTokens = promptTokens + completionTokens
      const completionId = `chatcmpl-mock-${crypto.randomUUID().slice(0, 12)}`
      const created = Math.floor(Date.now() / 1000)

      if (body.stream === true) {
        const encoder = new TextEncoder()
        const includeUsage = body.stream_options?.include_usage !== false
        const chunks = chunkString(reply, 24)

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (payload: unknown) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
            }

            send({
              id: completionId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
            })

            for (const part of chunks) {
              send({
                id: completionId,
                object: "chat.completion.chunk",
                created,
                model,
                choices: [{ index: 0, delta: { content: part }, finish_reason: null }],
              })
            }

            send({
              id: completionId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            })

            if (includeUsage) {
              send({
                id: completionId,
                object: "chat.completion.chunk",
                created,
                model,
                choices: [],
                usage: {
                  prompt_tokens: promptTokens,
                  completion_tokens: completionTokens,
                  total_tokens: totalTokens,
                },
              })
            }

            controller.enqueue(encoder.encode("data: [DONE]\n\n"))
            controller.close()
          },
        })

        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          },
        })
      }

      return jsonResponse({
        id: completionId,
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
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: totalTokens,
        },
      })
    }

    return jsonResponse(
      { error: { message: `Not found: ${url.pathname}`, type: "not_found_error" } },
      404,
    )
  },
})

console.log(`[mock-llm] listening on http://${server.hostname}:${server.port} (model=${DEFAULT_MODEL})`)
