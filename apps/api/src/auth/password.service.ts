import { Injectable } from "@nestjs/common";
import { argon2id, hash, verify } from "argon2";

/** Argon2id, paramètres OWASP : 19 Mio, 2 passes, 1 fil. */
const OPTIONS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  private decoy: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  /**
   * Sans empreinte (compte inconnu ou sans mot de passe), fait le même calcul sur un
   * leurre : la durée de la réponse ne révèle pas si le compte existe.
   */
  async verify(stored: string | null | undefined, password: string): Promise<boolean> {
    if (!stored) {
      this.decoy ??= this.hash("leurre-jamais-accepté");
      await verify(await this.decoy, password);
      return false;
    }
    return verify(stored, password);
  }
}
