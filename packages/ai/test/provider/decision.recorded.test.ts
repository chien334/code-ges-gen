import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { ai, type DecisionModel, type DecisionOptions } from "../../src/effect.js"
import * as Provider from "../../src/provider.js"
import * as OpenAIDecisions from "../../src/protocols/openai-decisions.js"
import { recordedTests } from "../recorded-test.js"

const questions = [
  {
    name: "department",
    type: "choice",
    instructions: "Which team should handle this support request?",
    choices: [
      { value: "billing", description: "Payments, invoices, refunds, or failed charges" },
      { value: "technical", description: "Bugs, outages, or integrations" },
      { value: "sales", description: "Pricing, upgrades, or new accounts" },
    ],
  },
  {
    name: "urgency",
    type: "score",
    instructions: "How urgent is this support request?",
    levels: [
      { label: "Can wait for normal support" },
      { label: "Needs prompt attention" },
      { label: "Actively blocking revenue" },
    ],
  },
  { name: "refund", type: "predicate", instructions: "Is the customer asking for a refund?" },
] as const

const ticket = "I was charged twice for the same invoice. Please refund the duplicate payment today."

const openai = recordedTests({
  prefix: "openai-decision",
  provider: "openai",
  protocol: "openai-decisions",
  requires: ["OPENAI_API_KEY"],
  metadata: { model: "gpt-6-luna" },
})

const openaiProvider = Provider.make({
  id: "openai",
  auth: Provider.apiKey("OPENAI_API_KEY"),
  baseURL: "https://api.openai.com/v1",
  apis: { decision: OpenAIDecisions.api },
})

describe("Decision recorded", () => {
  openai.effect("decides choice score and predicate questions about JSON state", () =>
    assertDecision(
      openaiProvider({ apiKey: process.env.OPENAI_API_KEY ?? "fixture" }).model("gpt-6-luna", {
        api: "openai-decisions",
      }),
      {
        ticket,
        plan: "pro",
      },
    ).pipe(
      Effect.map((response) => {
        expect(response.providerMetadata?.openai).toMatchObject({ model: "gpt-6-luna", usage: { input_tokens: 430 } })
        expect(response.usage?.outputTokens).toBe(0)
      }),
    ),
  )
})

const assertDecision = <Options extends DecisionOptions>(
  model: DecisionModel<Options>,
  input: Parameters<typeof ai.decision.generate>[0]["input"] = [{ type: "text", text: ticket }],
) =>
  Effect.gen(function* () {
    const response = yield* ai.decision.generate({ model, input, questions })
    const [department, urgency, refund] = response.answers
    if (department.type === "error" || urgency.type === "error" || refund.type === "error")
      throw new Error("expected every question to be answered")
    expect(department.choice).toBe("billing")
    expect(department.probabilities.find((item) => item.value === "billing")?.probability).toBeGreaterThan(0.5)
    expect(department.confidence).toBeGreaterThan(0)
    expect(urgency.probabilities.map((item) => item.label)).toEqual(questions[1].levels.map((level) => level.label))
    expect(urgency.score).toBeGreaterThanOrEqual(0)
    expect(urgency.score).toBeLessThanOrEqual(2)
    expect(urgency.confidence).toBeGreaterThan(0)
    expect(refund.probability).toBeGreaterThan(0.5)
    expect(response.usage?.inputTokens).toBeGreaterThan(0)
    return response
  })
