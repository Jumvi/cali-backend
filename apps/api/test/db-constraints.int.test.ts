import { randomUUID } from "node:crypto";
import { createPrismaClient, type Prisma, type PrismaClient } from "@cali/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Contraintes SQL de la base (migrations), invisibles dans le schéma Prisma. */
let prisma: PrismaClient;
let programId: string;
let levelId: string;
let classicId: string;
let powerId: string;
let studentId: string;

const unique = () => randomUUID().slice(0, 8);
const validFrom = new Date("2027-01-01T00:00:00Z");

function createOrder(data: Partial<Prisma.OrderUncheckedCreateInput> = {}) {
  return prisma.order.create({
    data: {
      number: `T-${unique()}`,
      studentId,
      type: "COURSE",
      subtotal: 10_000,
      total: 10_000,
      ...data,
    },
  });
}

beforeAll(async () => {
  // global-setup a déjà chargé .env et recréé cali_test.
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL manquant");
  prisma = createPrismaClient(url);

  const classic = await prisma.programFamily.create({ data: { code: unique(), name: "Classic" } });
  const power = await prisma.programFamily.create({ data: { code: unique(), name: "Power" } });
  classicId = classic.id;
  powerId = power.id;
  const program = await prisma.program.create({
    data: { familyId: classicId, name: "Adultes", audience: "ADULT" },
  });
  programId = program.id;
  const level = await prisma.level.create({
    data: {
      programId,
      order: 1,
      code: "L1",
      name: "Niveau 1",
      durationWeeks: 10,
      sessionsPerWeek: 3,
    },
  });
  levelId = level.id;
  const student = await prisma.student.create({
    data: { studentNo: `T-${unique()}`, firstName: "Test", lastName: "Fictif" },
  });
  studentId = student.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("prix", () => {
  it("refuse deux prix sans format sur la même période", async () => {
    const data = { kind: "COURSE", label: "Cours", programId, amount: 5_000, validFrom } as const;
    await prisma.price.create({ data });
    await expect(prisma.price.create({ data })).rejects.toThrow(/price_no_overlap/);
    // Un format précis est un autre tarif.
    await prisma.price.create({ data: { ...data, format: "ADAPTED" } });
  });

  it("accepte un prix de test par famille, mais un seul par période", async () => {
    const data = { kind: "PLACEMENT_TEST", label: "Test", amount: 1_000, validFrom } as const;
    await prisma.price.create({ data: { ...data, familyId: classicId } });
    await prisma.price.create({ data: { ...data, familyId: powerId } });
    await expect(prisma.price.create({ data: { ...data, familyId: powerId } })).rejects.toThrow(
      /price_no_overlap/,
    );
  });

  it("refuse un prix de cours sans programme", async () => {
    await expect(
      prisma.price.create({ data: { kind: "COURSE", label: "X", amount: 1, validFrom } }),
    ).rejects.toThrow(/price_target_valid/);
  });
});

describe("commandes", () => {
  it("accepte une remise de 60 %, refuse un total incohérent", async () => {
    await createOrder({ discount: 6_000, total: 4_000 });
    await expect(createOrder({ discount: 6_000, total: 5_000 })).rejects.toThrow(
      /order_amounts_valid/,
    );
  });

  it("refuse un créneau de test sur une commande de cours", async () => {
    const campus = await prisma.campus.create({
      data: { code: unique(), name: "Test", city: "Kinshasa" },
    });
    const slot = await prisma.placementSlot.create({
      data: {
        campusId: campus.id,
        familyId: classicId,
        startsAt: new Date("2027-01-09T08:00:00Z"),
        endsAt: new Date("2027-01-09T10:00:00Z"),
        capacity: 1,
      },
    });
    await createOrder({ type: "PLACEMENT_TEST", placementSlotId: slot.id });
    await expect(createOrder({ placementSlotId: slot.id })).rejects.toThrow(/order_target_valid/);
  });

  it("garde l'historique des statuts en ajout seul", async () => {
    const order = await createOrder();
    const { id } = await prisma.orderStatusHistory.create({
      data: {
        orderId: order.id,
        toStatus: "PENDING",
        toInternalStatus: "PROCESSING",
        actorType: "SYSTEM",
      },
    });
    const refused = /order_status_history est en ajout seul/;
    await expect(
      prisma.orderStatusHistory.update({ where: { id }, data: { reason: "modifié" } }),
    ).rejects.toThrow(refused);
    await expect(prisma.orderStatusHistory.delete({ where: { id } })).rejects.toThrow(refused);
  });
});

describe("inscriptions", () => {
  it("accepte une inscription à affecter sans classe, la refuse si elle est active", async () => {
    const order = await createOrder();
    const data = { studentId, levelId, orderId: order.id };
    const enrollment = await prisma.enrollment.create({ data });
    expect(enrollment).toMatchObject({ classId: null, status: "PENDING_ASSIGNMENT" });
    await expect(prisma.enrollment.create({ data: { ...data, status: "ACTIVE" } })).rejects.toThrow(
      /enrollment_active_has_class/,
    );
  });
});

describe("insensibilité à la casse", () => {
  it("refuse deux e-mails qui ne diffèrent que par la casse", async () => {
    const email = `${unique()}@example.test`;
    await prisma.user.create({ data: { loginId: unique(), email } });
    await expect(
      prisma.user.create({ data: { loginId: unique(), email: email.toUpperCase() } }),
    ).rejects.toThrow(/Unique constraint/);
  });
});

describe("coupons", () => {
  it("refuse un pourcentage supérieur à 100", async () => {
    await expect(
      prisma.coupon.create({ data: { code: unique(), type: "PERCENT", value: 101 } }),
    ).rejects.toThrow(/coupon_percent_valid/);
  });
});
