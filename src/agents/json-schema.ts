import { z } from "zod";

// Providers consume inline draft-07 schemas without a dialect declaration.
export function toJsonSchema(
  name: string,
  schema: z.ZodType,
): { name: string; schema: Record<string, unknown> } {
  const raw = z.toJSONSchema(schema, {
    target: "draft-7",
    reused: "inline",
    // Providers supply input. Defaulted fields may be absent, but object keys
    // must still be closed for strict structured output.
    io: "input",
    override({ zodSchema, jsonSchema }) {
      if (zodSchema instanceof z.ZodObject && !zodSchema.def.catchall) {
        jsonSchema.additionalProperties = false;
      }
      if (jsonSchema.type === "integer") {
        if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER)
          delete jsonSchema.maximum;
        if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER)
          delete jsonSchema.minimum;
      }
    },
  });
  delete raw.$schema;
  return { name, schema: raw };
}
