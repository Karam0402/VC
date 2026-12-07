import { type PipeTransform } from "@nestjs/common";
import type { z } from "zod";
import { AppException } from "./errors";

/**
 * Validates and normalises a body, query or param with a shared zod schema
 * from @erp/validation. Unknown keys are stripped (zod object default).
 * Usage: `@Body(new ZodPipe(registerSchema)) body: RegisterInput`
 */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw AppException.validation(
        result.error.issues.map((issue) => ({ path: issue.path.join(".") || "(root)", message: issue.message })),
      );
    }
    return result.data;
  }
}
