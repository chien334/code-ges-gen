#!/usr/bin/env bun

import path from "node:path"
import type { Schema as EffectSchema } from "../packages/schema/node_modules/effect"
import { Config } from "../packages/schema/src/config"

interface JsonSchema {
  readonly [key: string]: unknown
  readonly properties?: Readonly<Record<string, JsonSchema>>
}

const schemaPackageDir = path.resolve(import.meta.dir, "../packages/schema")
const effectEntry = Bun.resolveSync("effect", schemaPackageDir)
const { Schema } = (await import(effectEntry)) as { readonly Schema: typeof EffectSchema }

function document(schema: EffectSchema.Top): {
  readonly root: JsonSchema
  readonly definitions: Record<string, JsonSchema>
} {
  const result = Schema.toJsonSchemaDocument(schema, { onExcessProperty: "error" })
  const all = result.definitions as Record<string, JsonSchema>
  if (typeof result.schema.$ref !== "string") {
    return { root: result.schema as JsonSchema, definitions: all }
  }
  const refKey = result.schema.$ref.replace("#/$defs/", "")
  const { [refKey]: root, ...definitions } = all
  return { root: root ?? (result.schema as JsonSchema), definitions }
}

// Optional fields annotate their decoded side, which the encoded JSON Schema omits, so copy top-level descriptions
// from the type-side document.
function describe(properties: Readonly<Record<string, JsonSchema>>): Record<string, JsonSchema> {
  const typeDoc = document(Schema.toType(Config.Info)).root
  return Object.fromEntries(
    Object.entries(properties).map(([key, schema]) => [
      key,
      { ...schema, description: typeDoc.properties?.[key]?.description ?? schema.description },
    ]),
  )
}

export function buildSchema(): Record<string, unknown> {
  const { root, definitions } = document(Config.Info)
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://codevista.local/v2/cli.json",
    title: "CodeVista Configuration",
    type: "object",
    properties: describe(root.properties ?? {}),
    additionalProperties: false,
    $defs: definitions,
    allowComments: true,
    allowTrailingCommas: true,
  }
}

if (import.meta.main) {
  const defaultOut = path.resolve(import.meta.dir, "../docs/codevista.schema.json")
  const target = process.argv[2] ? path.resolve(process.argv[2]) : defaultOut
  await Bun.write(target, JSON.stringify(buildSchema(), null, 2) + "\n")
  console.log(`Exported schema to ${target}`)
}
