/**
 * Jeu de données FICTIF du référentiel (dossier §4 : `pnpm db:seed`).
 * Idempotent (upsert). L'offre réelle de janvier sera saisie par le staff.
 */
import { createPrismaClient } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL manquant");
if (process.env.NODE_ENV === "production") throw new Error("Seed fictif interdit en production.");
const prisma = createPrismaClient(url);

const campuses = [
  { code: "GOMBE", name: "Gombe", city: "Kinshasa" },
  { code: "LIMETE", name: "Limete", city: "Kinshasa" },
  { code: "BINZA", name: "Binza Pigeon", city: "Kinshasa" },
  { code: "KINKOLE", name: "Kinkole", city: "Kinshasa" },
  { code: "LUBUMBASHI", name: "Lubumbashi", city: "Lubumbashi" },
  { code: "ONLINE", name: "En ligne", city: "—", isOnline: true },
];

const families = [
  { code: "CLASSIC", name: "CALI Classic" },
  { code: "POWER_ENGLISH", name: "Power English" },
  { code: "EXAM_PREP", name: "Préparation aux examens" },
];

const slots = [
  { label: "Matin 6 h – 8 h", days: [1, 3, 5], startTime: "06:00", endTime: "08:00" },
  { label: "Midi 12 h – 14 h", days: [1, 3, 5], startTime: "12:00", endTime: "14:00" },
  { label: "Après-midi 16 h – 18 h", days: [2, 4], startTime: "16:00", endTime: "18:00" },
  { label: "Soir 18 h – 20 h", days: [2, 4], startTime: "18:00", endTime: "20:00" },
];

for (const c of campuses) {
  await prisma.campus.upsert({ where: { code: c.code }, update: c, create: c });
}
for (const f of families) {
  await prisma.programFamily.upsert({ where: { code: f.code }, update: f, create: f });
}

const classic = await prisma.programFamily.findUniqueOrThrow({ where: { code: "CLASSIC" } });
const adult = await prisma.program.upsert({
  where: { familyId_name: { familyId: classic.id, name: "Anglais général adultes" } },
  update: {},
  create: { familyId: classic.id, name: "Anglais général adultes", audience: "ADULT" },
});
for (let order = 1; order <= 6; order++) {
  await prisma.level.upsert({
    where: { programId_order_format: { programId: adult.id, order, format: "STANDARD" } },
    update: {},
    create: {
      programId: adult.id,
      order,
      name: `Niveau ${order}`,
      durationWeeks: 8,
      sessionsPerWeek: 3,
    },
  });
}
if ((await prisma.timeSlot.count()) === 0) {
  await prisma.timeSlot.createMany({ data: slots });
}

console.info(
  `Seed : ${campuses.length} campus, ${families.length} familles, 6 niveaux, ${slots.length} créneaux.`,
);
await prisma.$disconnect();
