import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@cali/db";
import { AppError } from "../common/app-error.js";
import { PRISMA } from "../prisma/prisma.module.js";

/** Propriété des données : un compte agit pour lui-même et pour ses enfants. */
@Injectable()
export class OwnershipService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /** Filtre Prisma des étudiants du compte, à réutiliser dans les requêtes liées. */
  studentsOf(userId: string) {
    return {
      deletedAt: null,
      OR: [{ userId }, { guardians: { some: { guardianId: userId } } }],
    };
  }

  /** 404 (et non 403) : ne révèle pas qu'un étudiant existe. */
  async assertStudent(userId: string, studentId: string): Promise<void> {
    const found = await this.prisma.student.findFirst({
      where: { id: studentId, ...this.studentsOf(userId) },
      select: { id: true },
    });
    if (!found) throw new AppError(404, "NOT_FOUND", "Étudiant introuvable.");
  }
}
