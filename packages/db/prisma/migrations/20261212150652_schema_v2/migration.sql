-- E-mails et codes promo insensibles à la casse.
CREATE EXTENSION IF NOT EXISTS citext;

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('STUDENT', 'STAFF', 'COMPANY', 'PROVIDER', 'SYSTEM');

-- AlterEnum
ALTER TYPE "ClassMode" ADD VALUE 'BLENDED';

-- DropForeignKey
ALTER TABLE "price" DROP CONSTRAINT "price_program_id_fkey";

-- DropForeignKey
ALTER TABLE "enrollment" DROP CONSTRAINT "enrollment_class_id_fkey";

-- AlterTable
ALTER TABLE "program" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "mode" "ClassMode" NOT NULL DEFAULT 'ONSITE',
ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "level" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "cefr" TEXT,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "minutes_per_session" INTEGER,
ADD COLUMN     "units" INTEGER;

-- Niveaux existants : code dérivé de l'ordre (L1, L2…) avant de le rendre obligatoire.
UPDATE "level" SET "code" = 'L' || "order";
ALTER TABLE "level" ALTER COLUMN "code" SET NOT NULL;

-- AlterTable
ALTER TABLE "price" ADD COLUMN     "family_id" UUID,
ADD COLUMN     "kind" "OrderType" NOT NULL,
ADD COLUMN     "label" TEXT NOT NULL,
ALTER COLUMN "program_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "coupon" ADD COLUMN     "max_per_student" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "code" SET DATA TYPE CITEXT;

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "first_name" TEXT,
ADD COLUMN     "last_name" TEXT,
ALTER COLUMN "email" SET DATA TYPE CITEXT;

-- AlterTable
ALTER TABLE "order" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "completed_at" TIMESTAMPTZ(3),
ADD COLUMN     "placed_by_id" UUID,
ADD COLUMN     "placement_slot_id" UUID,
ADD COLUMN     "subtotal" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "order_item" ADD COLUMN     "level_id" UUID,
ADD COLUMN     "level_label" TEXT,
ADD COLUMN     "price_id" UUID;

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "confirmed_at" TIMESTAMPTZ(3),
ADD COLUMN     "confirmed_by_id" UUID,
ADD COLUMN     "declared_by_id" UUID,
ADD COLUMN     "failure_reason" TEXT,
ADD COLUMN     "operator" TEXT,
ADD COLUMN     "payer_phone" TEXT,
ADD COLUMN     "proof_key" TEXT;

-- AlterTable
ALTER TABLE "refund" ADD COLUMN     "currency" "Currency" NOT NULL,
ADD COLUMN     "paid_at" TIMESTAMPTZ(3),
ADD COLUMN     "provider_reference" TEXT,
ADD COLUMN     "requested_by_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "enrollment" ADD COLUMN     "level_id" UUID NOT NULL,
ADD COLUMN     "postponed_to_session_id" UUID,
ALTER COLUMN "class_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "placement_booking" DROP COLUMN "level_result",
DROP COLUMN "slot_at",
ADD COLUMN     "assessed_at" TIMESTAMPTZ(3),
ADD COLUMN     "assigned_level_id" UUID,
ADD COLUMN     "cefr" TEXT,
ADD COLUMN     "comment" TEXT,
ADD COLUMN     "score" INTEGER,
ADD COLUMN     "slot_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "provider_reference" TEXT,
ADD COLUMN     "sent_at" TIMESTAMPTZ(3),
ADD COLUMN     "user_id" UUID;

-- AlterTable
ALTER TABLE "audit_log" ADD COLUMN     "actor_type" "ActorType",
ADD COLUMN     "user_agent" TEXT;

-- CreateTable
CREATE TABLE "level_label" (
    "id" UUID NOT NULL,
    "level_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "level_label_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_history" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "from_status" "OrderStatus",
    "to_status" "OrderStatus" NOT NULL,
    "from_internal_status" "OrderInternalStatus",
    "to_internal_status" "OrderInternalStatus" NOT NULL,
    "actor_type" "ActorType" NOT NULL,
    "actor_id" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_event" (
    "id" UUID NOT NULL,
    "payment_id" UUID,
    "provider" "PaymentProvider" NOT NULL,
    "event_type" TEXT NOT NULL,
    "provider_reference" TEXT,
    "signature_ok" BOOLEAN,
    "payload_enc" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counter" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "counter_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "placement_slot" (
    "id" UUID NOT NULL,
    "campus_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "mode" "ClassMode" NOT NULL DEFAULT 'ONSITE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "placement_slot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "level_label_level_id_valid_from_idx" ON "level_label"("level_id", "valid_from");

-- CreateIndex
CREATE INDEX "order_status_history_order_id_created_at_idx" ON "order_status_history"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_event_payment_id_idx" ON "payment_event"("payment_id");

-- CreateIndex
CREATE INDEX "payment_event_provider_reference_idx" ON "payment_event"("provider_reference");

-- CreateIndex
CREATE INDEX "placement_slot_campus_id_starts_at_idx" ON "placement_slot"("campus_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "level_program_id_code_format_key" ON "level"("program_id", "code", "format");

-- CreateIndex
CREATE INDEX "order_student_id_created_at_idx" ON "order"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "order_expires_at_idx" ON "order"("expires_at");

-- CreateIndex
CREATE INDEX "payment_order_id_idx" ON "payment"("order_id");

-- CreateIndex
CREATE INDEX "payment_status_created_at_idx" ON "payment"("status", "created_at");

-- CreateIndex
CREATE INDEX "enrollment_class_id_idx" ON "enrollment"("class_id");

-- CreateIndex
CREATE INDEX "placement_booking_student_id_idx" ON "placement_booking"("student_id");

-- CreateIndex
CREATE INDEX "placement_booking_slot_id_idx" ON "placement_booking"("slot_id");

-- AddForeignKey
ALTER TABLE "level_label" ADD CONSTRAINT "level_label_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "level"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price" ADD CONSTRAINT "price_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "program_family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price" ADD CONSTRAINT "price_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "program"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order" ADD CONSTRAINT "order_placement_slot_id_fkey" FOREIGN KEY ("placement_slot_id") REFERENCES "placement_slot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "level"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "price"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_event" ADD CONSTRAINT "payment_event_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "level"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "class"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_postponed_to_session_id_fkey" FOREIGN KEY ("postponed_to_session_id") REFERENCES "session"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_slot" ADD CONSTRAINT "placement_slot_campus_id_fkey" FOREIGN KEY ("campus_id") REFERENCES "campus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_slot" ADD CONSTRAINT "placement_slot_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "program_family"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_booking" ADD CONSTRAINT "placement_booking_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "placement_slot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_booking" ADD CONSTRAINT "placement_booking_assigned_level_id_fkey" FOREIGN KEY ("assigned_level_id") REFERENCES "level"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═════════════ Contraintes métier non exprimables dans le schéma Prisma ═════════════

-- Prix : une seule ligne active par (produit, famille, programme, niveau, format, campus).
-- Chaque colonne nulle est ramenée à une valeur, car NULL échappe à l'exclusion.
-- « format::text » est impossible ici (conversion non IMMUTABLE), d'où le CASE :
-- l'étendre si une valeur est ajoutée à "LevelFormat".
ALTER TABLE "price" DROP CONSTRAINT "price_no_overlap";
ALTER TABLE "price" ADD CONSTRAINT "price_no_overlap" EXCLUDE USING gist (
  "kind" WITH =,
  (COALESCE("family_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  (COALESCE("program_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  (COALESCE("level_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  (CASE "format" WHEN 'STANDARD' THEN 1 WHEN 'ADAPTED' THEN 2 WHEN 'CUSTOM' THEN 3 ELSE 0 END) WITH =,
  (COALESCE("campus_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  tstzrange("valid_from", "valid_until", '[)') WITH &&
);
ALTER TABLE "price" ADD CONSTRAINT "price_target_valid" CHECK (
  ("kind" = 'COURSE' AND "program_id" IS NOT NULL AND "family_id" IS NULL) OR
  ("kind" = 'PLACEMENT_TEST' AND "family_id" IS NOT NULL
    AND "program_id" IS NULL AND "level_id" IS NULL AND "format" IS NULL)
);

-- Commandes : "total" est le net à payer.
ALTER TABLE "order" DROP CONSTRAINT "order_amounts_valid";
ALTER TABLE "order" ADD CONSTRAINT "order_amounts_valid"
  CHECK ("total" = "subtotal" - "discount" AND "total" >= 0 AND "discount" >= 0);
ALTER TABLE "order" ADD CONSTRAINT "order_target_valid" CHECK (
  ("type" = 'COURSE' AND "placement_slot_id" IS NULL) OR
  ("type" = 'PLACEMENT_TEST' AND "class_id" IS NULL)
);

ALTER TABLE "coupon" ADD CONSTRAINT "coupon_percent_valid"
  CHECK ("type" <> 'PERCENT' OR "value" BETWEEN 1 AND 100);

ALTER TABLE "placement_slot" ADD CONSTRAINT "placement_slot_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "placement_slot" ADD CONSTRAINT "placement_slot_period_valid" CHECK ("ends_at" > "starts_at");

-- Inscriptions : une inscription active a forcément une classe ; file « à affecter » (RG-07).
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_active_has_class"
  CHECK ("status" <> 'ACTIVE' OR "class_id" IS NOT NULL);
CREATE INDEX "enrollment_unassigned_idx" ON "enrollment" ("created_at")
  WHERE "class_id" IS NULL AND "status" = 'PENDING_ASSIGNMENT';

-- Historique des commandes en AJOUT SEUL, comme audit_log : même fonction, message générique.
CREATE OR REPLACE FUNCTION "audit_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% est en ajout seul (% refusé)', TG_TABLE_NAME, TG_OP;
END;
$$;
CREATE TRIGGER "order_status_history_no_update_delete"
  BEFORE UPDATE OR DELETE ON "order_status_history"
  FOR EACH ROW EXECUTE FUNCTION "audit_log_append_only"();
CREATE TRIGGER "order_status_history_no_truncate"
  BEFORE TRUNCATE ON "order_status_history"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_append_only"();
