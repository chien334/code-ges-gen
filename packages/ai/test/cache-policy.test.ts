import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { ai, CacheHint, CompactionPart, LanguageModel, Message, ProviderID, ToolCallPart } from "../src/effect.js"
import { Auth } from "../src/route/auth.js"
import { compileRequest } from "../src/route/client.js"
import { AnthropicCompatible } from "../src/providers/anthropic-compatible.js"
import * as AnthropicMessages from "../src/protocols/anthropic-messages.js"
import * as OpenAIChat from "../src/protocols/openai-chat.js"
import { applyCachePolicy } from "../src/cache-policy.js"
import { it } from "./lib/effect.js"

const anthropicModel = LanguageModel.make({
  id: "claude-sonnet-4-5",
  provider: "anthropic",
  api: AnthropicMessages.api.with({
    baseURL: "https://api.anthropic.test/v1/",
    auth: Auth.header("x-api-key", "test"),
  }),
})

const openaiModel = LanguageModel.make({
  id: "gpt-4o-mini",
  provider: "openai",
  api: OpenAIChat.api.with({ baseURL: "https://api.openai.test/v1/", auth: Auth.bearer("test") }),
})

describe("applyCachePolicy", () => {
  it.effect("undefined cache resolves to 'auto' (the recommended default)", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          system: "You are concise.",
          prompt: "hi",
        }),
      )

      // A single system block is both the first and last boundary, so the auto
      // policy deduplicates it and still marks the conversation tail.
      expect(prepared.body).toMatchObject({
        system: [{ type: "text", text: "You are concise.", cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral" } }] }],
      })
    }),
  )

  it.effect("'auto' marks the last tool, first and last system parts, and final message boundary on Anthropic", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          system: [
            { type: "text", text: "Base agent" },
            { type: "text", text: "Project instructions" },
          ],
          tools: [{ name: "t1", description: "t1", inputSchema: { type: "object", properties: {} } }],
          messages: [
            Message.user("first user"),
            Message.assistant("assistant reply"),
            Message.user("latest user message"),
          ],
          cache: "auto",
        }),
      )

      expect(prepared.body).toMatchObject({
        tools: [{ name: "t1", cache_control: { type: "ephemeral" } }],
        system: [
          { type: "text", text: "Base agent", cache_control: { type: "ephemeral" } },
          { type: "text", text: "Project instructions", cache_control: { type: "ephemeral" } },
        ],
        messages: [
          { role: "user", content: [{ type: "text", text: "first user" }] },
          { role: "assistant", content: [{ type: "text", text: "assistant reply" }] },
          {
            role: "user",
            content: [{ type: "text", text: "latest user message", cache_control: { type: "ephemeral" } }],
          },
        ],
      })
    }),
  )

  it.effect("'auto' emits Anthropic cache markers on Anthropic-compatible routes", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: AnthropicCompatible.anthropicCompatible({
            apiKey: "test",
            baseURL: "https://messages.example.test/v1",
          }).model("compatible"),
          system: "You are concise.",
          prompt: "hi",
        }),
      )

      expect(prepared.api).toBe("messages")
      expect(prepared.body).toMatchObject({
        system: [{ type: "text", text: "You are concise.", cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral" } }] }],
      })
    }),
  )

  it.effect("'auto' is a no-op on OpenAI (implicit caching protocol)", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: openaiModel,
          system: "Sys",
          prompt: "hi",
          cache: "auto",
        }),
      )

      const body = prepared.body as { messages: Array<{ content: unknown }> }
      // OpenAI doesn't accept cache_control on messages — policy must skip.
      const flat = JSON.stringify(body)
      expect(flat).not.toContain("cache_control")
      expect(flat).not.toContain("cachePoint")
    }),
  )

  it.effect("'none' disables auto placement even when manual hints exist", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          system: "Sys",
          tools: [{ name: "t1", description: "t1", inputSchema: { type: "object", properties: {} } }],
          prompt: "hi",
          cache: "none",
        }),
      )

      expect(prepared.body).toMatchObject({
        tools: [{ name: "t1", cache_control: undefined }],
        system: [{ type: "text", text: "Sys", cache_control: undefined }],
      })
    }),
  )

  it.effect("granular object form: tools-only marks just tools", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          system: "Sys",
          tools: [{ name: "t1", description: "t1", inputSchema: { type: "object", properties: {} } }],
          prompt: "hi",
          cache: { tools: true, system: false, messages: false },
        }),
      )

      expect(prepared.body).toMatchObject({
        tools: [{ name: "t1", cache_control: { type: "ephemeral" } }],
        system: [{ type: "text", text: "Sys", cache_control: undefined }],
      })
    }),
  )

  const placementCases = [
    ["undefined", undefined, { tools: true, system: 2, messages: [2] }],
    ["'auto'", "auto", { tools: true, system: 2, messages: [2] }],
    ["'none'", "none", { tools: false, system: 0, messages: [] }],
    ["{ ttl }", { ttl: "1h" }, { tools: true, system: 2, messages: [2] }],
    ["{ tools: false }", { tools: false }, { tools: false, system: 2, messages: [2] }],
    ["{ system: false }", { system: false }, { tools: true, system: 0, messages: [2] }],
    ["{ messages: false }", { messages: false }, { tools: true, system: 2, messages: [] }],
    ["{ tools: false, system: false }", { tools: false, system: false }, { tools: false, system: 0, messages: [2] }],
    [
      "a full explicit object",
      { tools: false, system: true, messages: "latest-assistant", ttl: "1h" },
      { tools: false, system: 2, messages: [1] },
    ],
  ] as const

  const placementRequest = (model: LanguageModel, cache: (typeof placementCases)[number][1]) =>
    ai.request({
      model,
      system: [
        { type: "text", text: "Base agent" },
        { type: "text", text: "Project instructions" },
      ],
      tools: [{ name: "t1", description: "t1", inputSchema: { type: "object", properties: {} } }],
      messages: [Message.user("first user"), Message.assistant("reply"), Message.user("latest user")],
      cache,
    })

  const markedIndexes = <Item>(items: ReadonlyArray<Item>, marked: (item: Item) => boolean) =>
    items.flatMap((item, index) => (marked(item) ? [index] : []))

  placementCases.forEach(([name, cache, expected]) => {
    it.effect(`${name} on Anthropic keeps automatic placements for omitted keys`, () =>
      Effect.gen(function* () {
        const prepared = yield* compileRequest(placementRequest(anthropicModel, cache))
        const body = prepared.body as {
          tools: Array<{ cache_control?: unknown }>
          system: Array<{ cache_control?: unknown }>
          messages: Array<{ content: Array<{ cache_control?: unknown }> }>
        }

        expect({
          tools: body.tools[0]?.cache_control !== undefined,
          system: body.system.filter((part) => part.cache_control !== undefined).length,
          messages: markedIndexes(body.messages, (message) =>
            message.content.some((part) => part.cache_control !== undefined),
          ),
        }).toEqual(expected)
      }),
    )
  })

  it.effect("deduplicates tools before counting cache hints", () =>
    Effect.gen(function* () {
      const manual = new CacheHint({ type: "ephemeral" })
      const duplicate = (description: string) => ({
        name: "lookup",
        description,
        inputSchema: { type: "object" },
        cache: manual,
      })
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          prompt: "Hello",
          tools: [
            duplicate("first"),
            duplicate("second"),
            duplicate("third"),
            duplicate("fourth"),
            { name: "lookup", description: "final", inputSchema: { type: "object" } },
          ],
          cache: { tools: true },
        }),
      )

      expect(prepared.body.tools).toEqual([
        expect.objectContaining({ name: "lookup", description: "final", cache_control: { type: "ephemeral" } }),
      ])
    }),
  )

  it.effect("auto policy preserves manual CacheHints on other parts", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          system: [
            { type: "text", text: "first system", cache: new CacheHint({ type: "ephemeral", ttl: "1h" }) },
            { type: "text", text: "last system" },
          ],
          prompt: "hi",
          cache: "auto",
        }),
      )

      const body = prepared.body as {
        system: Array<{ text: string; cache_control?: unknown }>
        messages: Array<{ content: Array<{ cache_control?: unknown }> }>
      }
      expect(body.system[0]?.cache_control).toEqual({ type: "ephemeral", ttl: "1h" })
      expect(body.system[1]?.cache_control).toEqual({ type: "ephemeral" })
      expect(body.messages[0]?.content[0]?.cache_control).toEqual({ type: "ephemeral" })
    }),
  )

  it.effect("auto policy stays within the four-breakpoint cap when preserving manual hints", () =>
    Effect.gen(function* () {
      const request = ai.request({
        model: anthropicModel,
        system: [
          { type: "text", text: "Base agent" },
          {
            type: "text",
            text: "Manual context",
            cache: new CacheHint({ type: "ephemeral", ttl: "1h" }),
          },
          { type: "text", text: "Project instructions" },
        ],
        tools: [{ name: "t1", description: "t1", inputSchema: { type: "object", properties: {} } }],
        prompt: "hi",
        cache: "auto",
      })
      const applied = applyCachePolicy(request)
      expect(applied.tools[0]?.cache).toBeDefined()
      expect(applied.system.map((part) => part.cache !== undefined)).toEqual([true, true, true])
      const tail = applied.messages[0]!.content[0]!
      expect("cache" in tail ? tail.cache : undefined).toBeUndefined()
      expect(applyCachePolicy(applied)).toBe(applied)

      const prepared = yield* compileRequest(request)

      const body = prepared.body as {
        tools: Array<{ cache_control?: unknown }>
        system: Array<{ cache_control?: unknown }>
        messages: Array<{ content: Array<{ cache_control?: unknown }> }>
      }
      const marked = [
        ...body.tools.map((tool) => tool.cache_control),
        ...body.system.map((part) => part.cache_control),
        ...body.messages.flatMap((message) => message.content.map((part) => part.cache_control)),
      ].filter((cache) => cache !== undefined)
      expect(marked).toHaveLength(4)
      expect(body.system[1]?.cache_control).toEqual({ type: "ephemeral", ttl: "1h" })
      expect(body.messages[0]?.content[0]?.cache_control).toBeUndefined()
    }),
  )

  test("marks the final leaf inside a tool namespace", () => {
    const request = ai.request({
      model: anthropicModel,
      prompt: "Hello",
      tools: [
        {
          type: "namespace",
          name: "crm",
          tools: [
            { name: "lookup", description: "lookup", inputSchema: {} },
            { name: "orders", description: "orders", inputSchema: {} },
          ],
        },
      ],
      cache: { tools: true },
    })
    const applied = applyCachePolicy(request)
    const namespace = applied.tools[0]

    expect(namespace?.type).toBe("namespace")
    if (namespace?.type !== "namespace") throw new Error("Expected namespace")
    expect(namespace.tools[0]).not.toHaveProperty("cache")
    expect(namespace.tools[1]).toHaveProperty("cache", { type: "ephemeral" })
  })

  it.effect("a ttl-only policy keeps automatic placement", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({ model: anthropicModel, system: "Sys", prompt: "hi", cache: { ttl: "1h" } }),
      )

      expect(prepared.body).toMatchObject({
        system: [{ type: "text", text: "Sys", cache_control: { type: "ephemeral", ttl: "1h" } }],
        messages: [
          { role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral", ttl: "1h" } }] },
        ],
      })
    }),
  )

  it.effect("ttl in the policy flows through to wire markers", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          system: "Sys",
          prompt: "hi",
          cache: { system: true, ttl: "1h" },
        }),
      )

      expect(prepared.body).toMatchObject({
        system: [{ type: "text", text: "Sys", cache_control: { type: "ephemeral", ttl: "1h" } }],
      })
    }),
  )

  it.effect("messages: { tail: 2 } marks the last 2 message boundaries", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          messages: [Message.user("u1"), Message.assistant("a1"), Message.user("u2"), Message.assistant("a2")],
          cache: { messages: { tail: 2 } },
        }),
      )

      const body = prepared.body as { messages: Array<{ content: Array<{ cache_control?: unknown }> }> }
      expect(body.messages[0]?.content[0]?.cache_control).toBeUndefined()
      expect(body.messages[1]?.content[0]?.cache_control).toBeUndefined()
      expect(body.messages[2]?.content[0]?.cache_control).toEqual({ type: "ephemeral" })
      expect(body.messages[3]?.content[0]?.cache_control).toEqual({ type: "ephemeral" })
    }),
  )

  it.effect("'latest-assistant' marks the last assistant message", () =>
    Effect.gen(function* () {
      const prepared = yield* compileRequest(
        ai.request({
          model: anthropicModel,
          messages: [Message.user("u1"), Message.assistant("a1"), Message.user("u2")],
          cache: { messages: "latest-assistant" },
        }),
      )

      const body = prepared.body as { messages: Array<{ content: Array<{ cache_control?: unknown }> }> }
      expect(body.messages[0]?.content[0]?.cache_control).toBeUndefined()
      expect(body.messages[1]?.content[0]?.cache_control).toEqual({ type: "ephemeral" })
      expect(body.messages[2]?.content[0]?.cache_control).toBeUndefined()
    }),
  )

  test("skips non-cacheable parts when placing message breakpoints", () => {
    const compaction = CompactionPart.make({ provider: ProviderID.make("anthropic"), text: "summary" })
    const toolCall = ToolCallPart.make({ id: "tc_1", name: "lookup", input: {} })

    const mixed = ai.request({
      model: anthropicModel,
      messages: [Message.assistant([toolCall, compaction])],
      cache: { messages: "latest-assistant" },
    })
    const appliedMixed = applyCachePolicy(mixed)
    expect(appliedMixed.messages[0]?.content[0]).toMatchObject({
      type: "tool-call",
      id: "tc_1",
      cache: { type: "ephemeral" },
    })
    expect(appliedMixed.messages[0]?.content[1]).toEqual(compaction)

    const compactionOnly = ai.request({
      model: anthropicModel,
      messages: [Message.assistant([compaction])],
      cache: { messages: "latest-assistant" },
    })
    expect(applyCachePolicy(compactionOnly)).toBe(compactionOnly)
  })

  test("returns the same request reference when policy is a no-op (pure function)", () => {
    const request = ai.request({
      model: anthropicModel,
      prompt: "hi",
      cache: "none",
    })
    expect(applyCachePolicy(request)).toBe(request)
  })
})
