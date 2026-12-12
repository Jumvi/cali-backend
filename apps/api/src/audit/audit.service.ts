import { Inject, Injectable } from "@nestjs/common";
import type { ActorType, Prisma, PrismaClient } from "@cali/db";
import { PRISMA } from "../prisma/prisma.module.js";

export interface AuditEntry {
  actorType?: ActorType | null | undefined;
  actorId?: string | null | undefined;
  action: string;
  entity: string;
  entityId?: string | null | undefined;
  before?: Prisma.InputJsonValue | undefined;
  after?: Prisma.InputJsonValue | undefined;
  ip?: string | null | undefined;
  userAgent?: string | null | undefined;
}

/** Journal des actions sensibles (dossier §5.1), en ajout seul (trigger SQL). */
@Injectable()
export class AuditService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorType: entry.actorType ?? null,
        actorId: entry.actorId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        ...(entry.before !== undefined && { before: entry.before }),
        ...(entry.after !== undefined && { after: entry.after }),
        ip: entry.ip ?? null,
        userAgent: entry.userAgent ?? null,
      },
    });
  }

  latest(take = 50) {
    return this.prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take });
  }
}
