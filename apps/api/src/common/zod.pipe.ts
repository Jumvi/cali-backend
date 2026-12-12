import { type PipeTransform } from "@nestjs/common";
import { z, type ZodType } from "zod";
import { AppError } from "./app-error.js";

/** Validation Zod des entrées : refuse tout corps invalide AVANT la logique métier. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_FAILED", "Requête invalide.", {
        errors: z.flattenError(parsed.error).fieldErrors,
      });
    }
    return parsed.data;
  }
}
