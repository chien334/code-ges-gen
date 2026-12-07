import { Effect } from "effect"
import { ai, AI, DecisionModel, type DecisionRequestInput } from "../src/effect.js"
import type { DecisionModelRoute } from "../src/internal.js"
import { OpenAIDecisions, type OptionsInput as OpenAIDecisionOptions } from "../src/protocols/openai-decisions.js"
import { SystemOne } from "../src/protocols/system-one.js"
import { Provider } from "../src/provider.js"
import { OpenAICompatible } from "../src/providers/openai-compatible.js"

type Requirements<T> = T extends Effect.Effect<infer _A, infer _E, infer R> ? R : never
type Success<T> = T extends Effect.Effect<infer A, infer _E, infer _R> ? A : never
type Equal<A, B> = [A, B] extends [B, A] ? true : false
type Assert<T extends true> = T

const compatible = OpenAICompatible.openaiCompatible({ baseURL: "http://localhost:8080/v1", apiKey: "test" })
const responsesDecisions = Provider.make({
  id: "decisions",
  baseURL: "http://localhost:8080/v1",
  auth: Provider.apiKey("DECISION_API_KEY"),
  apis: {
    decision: OpenAIDecisions.api.with<OpenAIDecisionOptions>({}),
    systemOne: SystemOne.api,
  },
})

const request = ai.decision.request({
  model: compatible.model("jev-latest", { api: "system-one" }),
  input: { ticket: "refund" },
  questions: [
    { name: "topic", type: "choice", instructions: "Which team?", choices: [{ value: "billing" }, { value: true }] },
    { name: "severity", type: "score", instructions: "How severe?", levels: [{ label: "Low" }, { label: "High" }] },
    { name: "refund", type: "predicate", instructions: "Refund?" },
  ],
})

const result = ai.decision.generate(request)
type Answers = Success<typeof result>["answers"]
type Topic = Exclude<Answers[0], { readonly type: "error" }>
type Choice = Assert<Equal<Topic["choice"], "billing" | true>>
type Name = Assert<Equal<Answers[2]["name"], "refund">>
type ClientRequirements = Assert<Equal<Requirements<typeof result>, AI.Service>>
void (true satisfies Choice)
void (true satisfies Name)
void (true satisfies ClientRequirements)

// A built request is a plain object: pass it back to `generate` as is, or edit it with a spread.
const generated = ai.decision.generate(request)
type GeneratedAnswers = Assert<Equal<Success<typeof generated>["answers"], Answers>>
void (true satisfies GeneratedAnswers)
ai.decision.generate({ ...request, input: [{ type: "text", text: "Charged twice" }] })

Effect.gen(function* () {
  const response = yield* ai.decision.generate({
    model: compatible.model("jev-1.13", { api: "system-one" }),
    input: [{ type: "text", text: "hello" }],
    questions: [{ name: "greeting", type: "predicate", instructions: "Greeting?" }],
  })
  const greeting = response.answers[0]
  if (greeting.type === "error") return
  greeting.probability satisfies number
  // @ts-expect-error Predicate answers do not contain a selected choice.
  greeting.choice
  // @ts-expect-error There is one answer per question.
  response.answers[1]
})
;({
  model: compatible.model("jev-1.13", { api: "system-one" }),
  // @ts-expect-error Input is a JSON object or a list of parts, not a plain string.
  input: "hello",
  questions: [{ name: "ok", type: "predicate", instructions: "OK?" }],
}) satisfies DecisionRequestInput

declare const route: DecisionModelRoute<{ readonly temperature?: number }>
const custom = DecisionModel.make({ id: "custom", provider: "custom", route })
ai.decision.generate({
  model: custom,
  input: { text: "hello" },
  questions: [{ name: "ok", type: "predicate", instructions: "OK?" }],
  native: { temperature: 0.5 },
})
;({
  model: custom,
  input: { text: "hello" },
  questions: [{ name: "ok", type: "predicate", instructions: "OK?" }],
  // @ts-expect-error Selected decision models retain their provider option types.
  native: { temperature: "high" },
}) satisfies DecisionRequestInput<typeof custom>

const decisionModel = responsesDecisions().model("gpt-6-luna", { api: "openai-decisions" })
ai.decision.generate({
  model: decisionModel,
  input: { text: "hello" },
  questions: [{ name: "ok", type: "predicate", instructions: "OK?" }],
  native: { promptCacheKey: "support-v1", safetyIdentifier: "user-1" },
})
;({
  model: decisionModel,
  input: { text: "hello" },
  questions: [{ name: "ok", type: "predicate", instructions: "OK?" }],
  // @ts-expect-error OpenAI decision safety identifiers are strings.
  native: { safetyIdentifier: 1 },
}) satisfies DecisionRequestInput<typeof decisionModel>
