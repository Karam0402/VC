import { applyDecorators } from "@nestjs/common";
import { ApiBody, ApiQuery } from "@nestjs/swagger";
import { z } from "zod";

type Json = Record<string, unknown>;

/** Publish the zod schema that validates a request body in the OpenAPI document. */
export function ApiZodBody(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Json;
  delete json.$schema;
  return ApiBody({ schema: json as never });
}

/** Publish each top-level property of a zod object schema as a query parameter. */
export function ApiZodQuery(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, Json>; required?: string[] };
  const required = new Set(json.required ?? []);
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, prop]) =>
      ApiQuery({ name, required: required.has(name), schema: prop as never }),
    ),
  );
}
