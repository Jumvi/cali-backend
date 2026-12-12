import { Inject, Injectable } from "@nestjs/common";
import type { ChildCreate, ChildResponse, StudentResponse, StudentUpdate } from "@cali/contracts";
import { nextCaliId, type Prisma, type PrismaClient } from "@cali/db";
import { AuditService } from "../audit/audit.service.js";
import { OwnershipService } from "../auth/ownership.service.js";
import { AppError } from "../common/app-error.js";
import { PRISMA } from "../prisma/prisma.module.js";

const MAX_CHILDREN = 15;

const studentSelect = {
  id: true,
  studentNo: true,
  firstName: true,
  lastName: true,
  postName: true,
  birthDate: true,
  sex: true,
  profession: true,
  city: true,
  commune: true,
} satisfies Prisma.StudentSelect;

/** Fiches étudiant d'un compte : la sienne et celles de ses enfants. */
@Injectable()
export class StudentsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly ownership: OwnershipService,
    private readonly audit: AuditService,
  ) {}

  async own(userId: string): Promise<StudentResponse | null> {
    const student = await this.prisma.student.findFirst({
      where: { userId, deletedAt: null },
      select: studentSelect,
    });
    return student && present(student);
  }

  async children(guardianId: string): Promise<ChildResponse[]> {
    const links = await this.prisma.guardianLink.findMany({
      where: { guardianId, student: { deletedAt: null } },
      orderBy: { createdAt: "asc" },
      select: { relationship: true, student: { select: studentSelect } },
    });
    return links.map((l) => ({ ...present(l.student), relationship: l.relationship }));
  }

  /** Enfant rattaché au parent, sans compte propre : il a son numéro, pas de connexion. */
  async addChild(guardianId: string, input: ChildCreate): Promise<ChildResponse> {
    const { relationship, ...profile } = input;
    if ((await this.prisma.guardianLink.count({ where: { guardianId } })) >= MAX_CHILDREN) {
      throw new AppError(400, "VALIDATION_FAILED", `${MAX_CHILDREN} enfants au maximum.`);
    }
    const student = await this.prisma.$transaction(async (tx) =>
      tx.student.create({
        data: {
          ...toData(profile),
          firstName: profile.firstName,
          lastName: profile.lastName,
          studentNo: await nextCaliId(tx),
          guardians: { create: { guardianId, relationship } },
        },
        select: studentSelect,
      }),
    );
    await this.record("student.child_added", guardianId, student.id);
    return { ...present(student), relationship };
  }

  async update(userId: string, studentId: string, input: StudentUpdate): Promise<StudentResponse> {
    await this.ownership.assertStudent(userId, studentId);
    const student = await this.prisma.student.update({
      where: { id: studentId },
      data: toData(input),
      select: studentSelect,
    });
    await this.record("student.updated", userId, studentId);
    return present(student);
  }

  private record(action: string, actorId: string, studentId: string): Promise<void> {
    return this.audit.record({
      actorType: "STUDENT",
      actorId,
      action,
      entity: "student",
      entityId: studentId,
    });
  }
}

/** Champs absents = inchangés ; la date devient un jour UTC (colonne DATE). */
function toData({ birthDate, ...rest }: StudentUpdate) {
  const defined = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined),
  ) as Record<never, never> & Partial<Record<keyof typeof rest, string>>;
  return { ...defined, ...(birthDate !== undefined && { birthDate: new Date(birthDate) }) };
}

function present<T extends { birthDate: Date | null }>(student: T) {
  return { ...student, birthDate: student.birthDate?.toISOString().slice(0, 10) ?? null };
}
