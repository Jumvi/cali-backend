import { tmpdir } from "node:os";
import { resolve } from "node:path";

/** Réponses observées pendant les tests, comparées à Swagger par zz-contract.int.test.ts. */
export const RECORD_FILE = resolve(tmpdir(), "cali-api-contract.jsonl");

export interface Observed {
  route: string;
  status: number;
  code: string | null;
}
