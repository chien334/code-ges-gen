import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { HttpClientRequest } from "effect/http"
import { AI, ai, Media, Usage } from "../src/effect.js"
import { OpenAIDecisions } from "../src/protocols/openai-decisions.js"
import { SystemOne } from "../src/protocols/system-one.js"
import { Provider } from "../src/provider.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"
import { it } from "./lib/effect.js"
import { dynamicResponse, json, type Handler } from "./lib/http.js"

const client = (handler: Handler) => AI.layer.pipe(Layer.provide(dynamicResponse(handler)))
const offline = client(() => Effect.die("an invalid decision request reached the network"))

const systemOneProvider = Provider.make({
  id: "typesafe",
  baseURL: "https://typesafe.test/v1/",
  auth: Provider.apiKey("TYPESAFE_API_KEY"),
  apis: {
    decision: SystemOne.api.with({ compatibility: { mediaInput: "assets" } }),
  },
})

const openaiProvider = Provider.make({
  id: "openai",
  baseURL: "https://openai.test/v1",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  apis: { decision: OpenAIDecisions.api },
})

const png = Media.bytes(new Uint8Array([1, 2, 3]), "image/png")

const questions = [
  {
    name: "department",
    type: "choice",
    instructions: "Which team should handle this?",
    choices: [{ value: "billing", description: "Payments and refunds" }, { value: "technical" }],
  },
  {
    name: "urgency",
    type: "score",
    instructions: "How urgent is this?",
    levels: [{ label: "Can wait" }, { label: "Needs attention", description: "Same day" }, { label: "Blocking" }],
  },
  { name: "refund", type: "predicate", instructions: "Is the customer asking for a refund?" },
] as const

const defect = {
  name: "defect",
  type: "predicate",
  instructions: "Is the customer reporting a product defect?",
  criteria: {
    true: "The product itself is broken or faulty.",
    false: "Preference, sizing, shipping, or pricing complaint.",
  },
} as const

const systemOneAnswers = {
  department: { type: "choice", choice: "billing", probabilities: { technical: 0.1, billing: 0.9 }, confidence: 0.8 },
  urgency: {
    type: "score",
    score: 1.2,
    probabilities: { "2": 0.2, "0": 0, "1": 0.8 },
    legend: { "0": "Can wait", "1": "Needs attention: Same day", "2": "Blocking" },
    confidence: 0.6,
  },
  refund: { type: "noul", noul: 0.97 },
}

const expectedAnswers = [
  {
    name: "department",
    type: "choice",
    choice: "billing",
    probabilities: [
      { value: "billing", probability: 0.9 },
      { value: "technical", probability: 0.1 },
    ],
    confidence: 0.8,
  },
  {
    name: "urgency",
    type: "score",
    score: 1.2,
    probabilities: [
      { value: 0, label: "Can wait", probability: 0 },
      { value: 1, label: "Needs attention", probability: 0.8 },
      { value: 2, label: "Blocking", probability: 0.2 },
    ],
    confidence: 0.6,
  },
  { name: "refund", type: "predicate", probability: 0.97 },
]

describe("Decision", () => {
  it.effect("decides through System One with image assets", () =>
    Effect.gen(function* () {
      const response = yield* ai.decision.generate({
        model: systemOneProvider({
          apiKey: "test",
          baseURL: "https://typesafe.test/v1/",
          headers: { "x-default": "yes" },
          body: { deployment: "test" },
        }).model("jev-latest", { api: "system-one" }),
        input: [
          { type: "text", text: "Ticket:" },
          { type: "json", value: { ticket: "Please refund the duplicate charge." } },
          { type: "media", media: png },
        ],
        questions,
        native: { trace: { enabled: true } },
        http: { headers: { "x-request": "yes" }, body: { request_metadata: "value" }, query: { trace: "1" } },
      })

      expect(response.answers).toEqual(expectedAnswers)
      expect(response.usage?.totalTokens).toBe(36)
      expect(response.providerMetadata).toEqual({
        typesafe: { model: "jev-1.14.0", usage: { input_tokens: 30, output_tokens: 6 } },
      })
    }).pipe(
      Effect.provide(
        client((input) =>
          Effect.gen(function* () {
            const request = yield* HttpClientRequest.toWeb(input.request).pipe(Effect.orDie)
            expect(request.url).toBe("https://typesafe.test/v1/systemone?trace=1")
            expect(request.headers.get("authorization")).toBe("Bearer test")
            expect(request.headers.get("x-default")).toBe("yes")
            expect(request.headers.get("x-request")).toBe("yes")
            expect(JSON.parse(input.text)).toEqual({
              deployment: "test",
              request_metadata: "value",
              trace: { enabled: true },
              model: "jev-latest",
              state: ["Ticket:", { ticket: "Please refund the duplicate charge." }, "<image-1>"],
              assets: { "<image-1>": { type: "image", format: "png", data_base64: "AQID" } },
              questions: {
                department: {
                  type: "choice",
                  instructions: "Which team should handle this?",
                  criteria: { billing: "Payments and refunds", technical: null },
                },
                urgency: {
                  type: "score",
                  instructions: "How urgent is this?",
                  criteria: ["Can wait", "Needs attention: Same day", "Blocking"],
                },
                refund: { type: "noul", instructions: "Is the customer asking for a refund?" },
              },
            })
            return json(input, {
              model: "jev-1.14.0",
              answers: systemOneAnswers,
              usage: { input_tokens: 30, output_tokens: 6 },
            })
          }),
        ),
      ),
    ),
  )

  it.effect("sends a lone input object as the System One state and maps boolean choices back", () =>
    ai.decision
      .generate({
        model: OpenAICompatible.openaiCompatible({
          provider: "compatible",
          apiKey: "compat-key",
          baseURL: "https://compat.test/v1",
        }).model("jev-1.13", { api: "system-one" }),
        input: { ticket: "hello" },
        questions: [
          {
            name: "greeting",
            type: "choice",
            instructions: "Is this a greeting?",
            choices: [{ value: true }, { value: false }],
          },
        ],
      })
      .pipe(
        Effect.tap((response) =>
          Effect.sync(() => {
            const answer = response.answers[0]
            if (answer.type !== "choice") throw new Error("expected a choice answer")
            expect(answer.choice).toBe(true)
            expect(answer.probabilities).toEqual([
              { value: true, probability: 0.99 },
              { value: false, probability: 0.01 },
            ])
            expect(response.usage).toEqual(
              new Usage({ inputTokens: 10, outputTokens: 2, totalTokens: 12, cost: 0.0004 }),
            )
            expect(response.providerMetadata).toEqual({
              compatible: { model: "jev-1.13.0", usage: { input_tokens: 10, output_tokens: 2, cost: 0.0004 } },
            })
          }),
        ),
        Effect.provide(
          client((input) => {
            expect(input.request.url).toBe("https://compat.test/v1/systemone")
            expect(input.request.headers.authorization).toBe("Bearer compat-key")
            expect(JSON.parse(input.text)).toEqual({
              model: "jev-1.13",
              state: { ticket: "hello" },
              questions: {
                greeting: {
                  type: "choice",
                  instructions: "Is this a greeting?",
                  criteria: { true: null, false: null },
                },
              },
            })
            return Effect.succeed(
              json(input, {
                model: "jev-1.13.0",
                answers: {
                  greeting: {
                    type: "choice",
                    choice: "true",
                    probabilities: { false: 0.01, true: 0.99 },
                    confidence: 1,
                  },
                },
                usage: { input_tokens: 10, output_tokens: 2, cost: 0.0004 },
              }),
            )
          }),
        ),
      ),
  )

  it.effect("rejects a choice with both a boolean and a string of the same text for System One", () =>
    Effect.gen(function* () {
      const error = yield* ai.decision
        .generate({
          model: systemOneProvider().model("jev-latest", { api: "system-one" }),
          input: { ticket: "hello" },
          questions: [
            { name: "ok", type: "choice", instructions: "OK?", choices: [{ value: true }, { value: "true" }] },
          ],
        })
        .pipe(Effect.flip)
      expect(error.reason._tag).toBe("InvalidRequest")
      expect(error.message).toContain("ok")
    }).pipe(Effect.provide(offline)),
  )

  it.effect("returns a System One host's refusals as per-question errors", () =>
    ai.decision
      .generate({
        model: OpenAICompatible.openaiCompatible({
          provider: "compatible",
          apiKey: "compat-key",
          baseURL: "https://compat.test/v1",
        }).model("openai/gpt-6-luna-decisions", { api: "system-one" }),
        input: [{ type: "text", text: "hello" }],
        questions: [
          { name: "greeting", type: "predicate", instructions: "Is this a greeting?" },
          { name: "unsafe", type: "predicate", instructions: "Something the model declines" },
        ],
      })
      .pipe(
        Effect.tap((response) =>
          Effect.sync(() =>
            expect(response.answers).toEqual([
              { name: "greeting", type: "predicate", probability: 0.99 },
              { name: "unsafe", type: "error", reason: "refusal" },
            ]),
          ),
        ),
        Effect.provide(
          client((input) =>
            Effect.succeed(
              json(input, {
                model: "openai/gpt-6-luna-decisions",
                answers: { greeting: { type: "noul", noul: 0.99 }, unsafe: { type: "refusal" } },
              }),
            ),
          ),
        ),
      ),
  )

  it.effect("decides through OpenAI Decisions", () =>
    ai.decision
      .generate({
        model: openaiProvider({
          apiKey: "openai-key",
          baseURL: "https://openai.test/v1",
        }).model("gpt-6-luna", { api: "openai-decisions" }),
        http: { query: { api: "v1" } },
        input: [
          { type: "text", text: "Ticket:" },
          { type: "json", value: { ticket: "Please refund the duplicate charge." } },
          { type: "json", value: 42 },
          { type: "media", media: png },
          { type: "media", media: Media.url("https://assets.test/receipt.jpg", { mediaType: "image/jpeg" }) },
        ],
        questions,
        native: { safetyIdentifier: "user-1", promptCacheKey: "support-v1" },
      })
      .pipe(
        Effect.tap((response) =>
          Effect.sync(() => {
            expect(response.answers).toEqual(expectedAnswers)
            expect(response.usage?.inputTokens).toBe(40)
            expect(response.providerMetadata).toEqual({
              openai: { model: "gpt-6-luna", usage: { input_tokens: 40, output_tokens: 0, total_tokens: 40 } },
            })
          }),
        ),
        Effect.provide(
          client((input) => {
            expect(input.request.url).toBe("https://openai.test/v1/decisions?api=v1")
            expect(input.request.headers.authorization).toBe("Bearer openai-key")
            expect(JSON.parse(input.text)).toEqual({
              safety_identifier: "user-1",
              prompt_cache_key: "support-v1",
              model: "gpt-6-luna",
              input: [
                {
                  role: "user",
                  content: [
                    { type: "input_text", text: "Ticket:" },
                    { type: "input_json", data: { ticket: "Please refund the duplicate charge." } },
                    { type: "input_text", text: "42" },
                    { type: "input_image", image_url: "data:image/png;base64,AQID" },
                    { type: "input_image", image_url: "https://assets.test/receipt.jpg" },
                  ],
                },
              ],
              questions: [
                {
                  name: "department",
                  type: "choice",
                  instructions: "Which team should handle this?",
                  choices: [{ value: "billing", description: "Payments and refunds" }, { value: "technical" }],
                },
                {
                  name: "urgency",
                  type: "score",
                  instructions: "How urgent is this?",
                  levels: [
                    { label: "Can wait" },
                    { label: "Needs attention", description: "Same day" },
                    { label: "Blocking" },
                  ],
                },
                { name: "refund", type: "predicate", instructions: "Is the customer asking for a refund?" },
              ],
            })
            return Effect.succeed(
              json(input, {
                model: "gpt-6-luna",
                answers: [
                  { type: "predicate", name: "refund", probability: 0.97 },
                  {
                    type: "choice",
                    name: "department",
                    choice: "billing",
                    probabilities: [
                      { value: "billing", probability: 0.9 },
                      { value: "technical", probability: 0.1 },
                    ],
                    confidence: 0.8,
                  },
                  {
                    type: "score",
                    name: "urgency",
                    score: 1.2,
                    probabilities: [
                      { value: 0, label: "Can wait", probability: 0 },
                      { value: 1, label: "Needs attention", probability: 0.8 },
                      { value: 2, label: "Blocking", probability: 0.2 },
                    ],
                    confidence: 0.6,
                  },
                ],
                usage: { input_tokens: 40, output_tokens: 0, total_tokens: 40 },
              }),
            )
          }),
        ),
      ),
  )

  it.effect("returns OpenAI refusals as per-question errors", () =>
    ai.decision
      .generate({
        model: openaiProvider({ apiKey: "openai-key" }).model("gpt-6-luna", { api: "openai-decisions" }),
        input: [{ type: "text", text: "hello" }],
        questions: [
          { name: "greeting", type: "predicate", instructions: "Is this a greeting?" },
          { name: "unsafe", type: "predicate", instructions: "Something the model declines" },
          { name: "explained", type: "predicate", instructions: "Something the model declines with a reason" },
        ],
      })
      .pipe(
        Effect.tap((response) =>
          Effect.sync(() =>
            expect(response.answers).toEqual([
              { name: "greeting", type: "predicate", probability: 0.99 },
              { name: "unsafe", type: "error", reason: "refusal" },
              { name: "explained", type: "error", reason: "refusal", message: "I can't help with that." },
            ]),
          ),
        ),
        Effect.provide(
          client((input) =>
            Effect.succeed(
              json(input, {
                model: "gpt-6-luna",
                answers: [
                  { type: "predicate", name: "greeting", probability: 0.99 },
                  { type: "refusal", name: "unsafe" },
                  { type: "refusal", name: "explained", message: "I can't help with that." },
                ],
              }),
            ),
          ),
        ),
      ),
  )

  it.effect("rejects audio for OpenAI Decisions before network I/O", () =>
    Effect.gen(function* () {
      const error = yield* ai.decision
        .generate({
          model: openaiProvider({ apiKey: "openai-key" }).model("gpt-6-luna", { api: "openai-decisions" }),
          input: [{ type: "media", media: Media.base64("AAAA", "audio/wav") }],
          questions: [{ name: "speech", type: "predicate", instructions: "Is someone speaking?" }],
        })
        .pipe(Effect.flip)
      expect(error.reason._tag).toBe("UnsupportedOperation")
      expect(error.message).toContain("audio")
    }).pipe(Effect.provide(offline)),
  )

  it.effect("sends predicate criteria as System One criteria", () =>
    ai.decision
      .generate({
        model: systemOneProvider({ apiKey: "test" }).model("jev-latest", { api: "system-one" }),
        input: [{ type: "text", text: "I returned the sweater because I prefer green." }],
        questions: [defect],
      })
      .pipe(
        Effect.tap((response) =>
          Effect.sync(() =>
            expect(response.answers).toEqual([{ name: "defect", type: "predicate", probability: 0.03 }]),
          ),
        ),
        Effect.provide(
          client((input) => {
            expect(JSON.parse(input.text).questions).toEqual({
              defect: {
                type: "noul",
                instructions: "Is the customer reporting a product defect?",
                criteria: {
                  true: "The product itself is broken or faulty.",
                  false: "Preference, sizing, shipping, or pricing complaint.",
                },
              },
            })
            return Effect.succeed(
              json(input, { model: "jev-latest", answers: { defect: { type: "noul", noul: 0.03 } } }),
            )
          }),
        ),
      ),
  )

  it.effect("appends predicate criteria to OpenAI Decisions instructions", () =>
    ai.decision
      .generate({
        model: openaiProvider({ apiKey: "openai-key" }).model("gpt-6-luna", { api: "openai-decisions" }),
        input: [{ type: "text", text: "I returned the sweater because I prefer green." }],
        questions: [defect, { ...defect, name: "only_true", criteria: { true: "The product is broken." } }],
      })
      .pipe(
        Effect.provide(
          client((input) => {
            expect(JSON.parse(input.text).questions).toEqual([
              {
                name: "defect",
                type: "predicate",
                instructions:
                  "Is the customer reporting a product defect?\n\nTrue means: The product itself is broken or faulty.\nFalse means: Preference, sizing, shipping, or pricing complaint.",
              },
              {
                name: "only_true",
                type: "predicate",
                instructions: "Is the customer reporting a product defect?\n\nTrue means: The product is broken.",
              },
            ])
            return Effect.succeed(
              json(input, {
                model: "gpt-6-luna",
                answers: [
                  { type: "predicate", name: "defect", probability: 0.03 },
                  { type: "predicate", name: "only_true", probability: 0.04 },
                ],
              }),
            )
          }),
        ),
      ),
  )

  it.effect("fails the call when an answer picks an option that wasn't offered", () =>
    ai.decision
      .generate({
        model: openaiProvider({ apiKey: "openai-key" }).model("gpt-6-luna", { api: "openai-decisions" }),
        input: [{ type: "text", text: "refund" }],
        questions: [{ name: "tone", type: "choice", instructions: "Tone?", choices: [{ value: "calm" }] }],
      })
      .pipe(
        Effect.flip,
        Effect.tap((error) => Effect.sync(() => expect(error.reason._tag).toBe("InvalidProviderOutput"))),
        Effect.provide(
          client((input) =>
            Effect.succeed(
              json(input, {
                model: "gpt-6-luna",
                answers: [
                  {
                    type: "choice",
                    name: "tone",
                    choice: "angry",
                    probabilities: [{ value: "angry", probability: 1 }],
                    confidence: 1,
                  },
                ],
              }),
            ),
          ),
        ),
      ),
  )

  it.effect("fails the call when System One leaves a question unanswered", () =>
    ai.decision
      .generate({
        model: systemOneProvider({ apiKey: "test" }).model("jev-latest", { api: "system-one" }),
        input: [{ type: "text", text: "refund" }],
        questions: [
          { name: "refund", type: "predicate", instructions: "Refund?" },
          { name: "angry", type: "predicate", instructions: "Angry?" },
        ],
      })
      .pipe(
        Effect.flip,
        Effect.tap((error) => Effect.sync(() => expect(error.reason._tag).toBe("InvalidProviderOutput"))),
        Effect.provide(
          client((input) =>
            Effect.succeed(json(input, { model: "jev-1.14.0", answers: { refund: { type: "noul", noul: 0.9 } } })),
          ),
        ),
      ),
  )

  it.effect("rejects duplicate question names before network I/O", () =>
    Effect.gen(function* () {
      const error = yield* ai.decision
        .generate({
          model: systemOneProvider().model("jev-latest", { api: "system-one" }),
          input: [{ type: "text", text: "hello" }],
          questions: [
            { name: "same", type: "predicate", instructions: "One?" },
            { name: "same", type: "predicate", instructions: "Two?" },
          ],
        })
        .pipe(Effect.flip)
      expect(error.reason._tag).toBe("InvalidRequest")
    }).pipe(Effect.provide(offline)),
  )
})
