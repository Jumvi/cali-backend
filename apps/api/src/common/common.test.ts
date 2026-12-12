import { HttpException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "./app-error.js";
import { ProblemFilter } from "./problem.filter.js";
import { ZodPipe } from "./zod.pipe.js";

function run(exception: unknown) {
  const res = { status: vi.fn(), type: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.type.mockReturnValue(res);
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ originalUrl: "/api/v1/x" }),
      getResponse: () => res,
    }),
  };
  new ProblemFilter().catch(exception, host as never);
  return {
    status: res.status.mock.calls[0]?.[0] as number,
    type: res.type.mock.calls[0]?.[0] as string,
    body: res.json.mock.calls[0]?.[0] as Record<string, unknown>,
  };
}

describe("ProblemFilter (RFC 9457)", () => {
  it("traduit une erreur métier avec son code stable", () => {
    const out = run(new AppError(409, "CLASS_FULL", "Classe complète.", { classId: "c1" }));
    expect(out.status).toBe(409);
    expect(out.type).toBe("application/problem+json");
    expect(out.body).toMatchObject({
      code: "CLASS_FULL",
      status: 409,
      detail: "Classe complète.",
      classId: "c1",
      instance: "/api/v1/x",
    });
  });

  it("mappe les exceptions HTTP de Nest", () => {
    expect(run(new NotFoundException()).body.code).toBe("NOT_FOUND");
  });

  it("ne divulgue rien d'une erreur inattendue", () => {
    const out = run(new Error("mot de passe de la base : secret"));
    expect(out.status).toBe(500);
    expect(out.body).toMatchObject({ code: "INTERNAL", detail: "Erreur interne." });
    expect(JSON.stringify(out.body)).not.toContain("secret");
  });

  it("masque le détail d'une HttpException 5xx", () => {
    expect(run(new HttpException("détail interne", 503)).body.detail).toBe("Erreur interne.");
  });
});

describe("ZodPipe", () => {
  const pipe = new ZodPipe(z.strictObject({ n: z.number() }));
  it("renvoie la valeur validée", () => {
    expect(pipe.transform({ n: 1 })).toEqual({ n: 1 });
  });
  it("lève VALIDATION_FAILED avec les erreurs par champ", () => {
    try {
      pipe.transform({ n: "x" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
      expect((error as AppError).extra.errors).toHaveProperty("n");
    }
  });
});
