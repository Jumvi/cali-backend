import { describe, expect, it } from "vitest";
import { actions, can, permissions, scopeFor } from "./permissions.js";
import { roles } from "./roles.js";

describe("matrice des permissions (§9)", () => {
  // Un test par case : toute case non prévue dans la matrice DOIT être refusée.
  for (const action of actions) {
    for (const role of roles) {
      const expected = permissions[action][role] ?? null;
      it(`${role} → ${action} : ${expected ?? "refusé"}`, () => {
        expect(scopeFor(action, [role])).toBe(expected);
      });
    }
  }

  it("cumule les rôles : le premier rôle qui autorise l'action donne la portée", () => {
    expect(scopeFor("orders.read", ["TEACHER", "ENROLLMENT"])).toBe("campus");
    expect(can("users.manage", ["STUDENT", "TEACHER"])).toBe(false);
  });

  it("refuse tout à un utilisateur sans rôle", () => {
    expect(actions.some((a) => can(a, []))).toBe(false);
  });

  it("réserve la gestion des comptes à l'admin", () => {
    expect(roles.filter((r) => can("users.manage", [r]))).toEqual(["ADMIN"]);
  });
});
