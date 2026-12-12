-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('STUDENT', 'STAFF');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('SIGNUP', 'LOGIN', 'PASSWORD_RESET');

-- DropForeignKey
ALTER TABLE "refresh_token" DROP CONSTRAINT "refresh_token_user_id_fkey";

-- DropIndex
DROP INDEX "otp_code_phone_idx";

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "login_id" TEXT;

-- Comptes existants : identifiant CALI par année et ordre de création (heure de Kinshasa).
UPDATE "user" SET "login_id" = n."login_id"
FROM (
  SELECT "id",
    'CE' || to_char("created_at" AT TIME ZONE 'Africa/Kinshasa', 'YY') || '-' || lpad(
      row_number() OVER (
        PARTITION BY date_part('year', "created_at" AT TIME ZONE 'Africa/Kinshasa')
        ORDER BY "created_at", "id"
      )::text, 5, '0') AS "login_id"
  FROM "user"
) n
WHERE n."id" = "user"."id";
ALTER TABLE "user" ALTER COLUMN "login_id" SET NOT NULL;

-- Les compteurs annuels reprennent après le dernier numéro attribué.
INSERT INTO "counter" ("key", "value")
SELECT 'cali_id:' || to_char("created_at" AT TIME ZONE 'Africa/Kinshasa', 'YYYY'), count(*)
FROM "user" GROUP BY 1;

-- Le titulaire d'un compte a le même numéro d'étudiant que d'identifiant.
UPDATE "student" SET "student_no" = u."login_id" FROM "user" u WHERE u."id" = "student"."user_id";
DROP SEQUENCE "student_no_seq";

-- AlterTable
ALTER TABLE "student" ADD COLUMN     "city" TEXT,
ADD COLUMN     "commune" TEXT;

-- Codes valables 5 minutes : rien à conserver.
DELETE FROM "otp_code";

-- AlterTable
ALTER TABLE "otp_code" DROP COLUMN "phone",
ADD COLUMN     "purpose" "OtpPurpose" NOT NULL,
ADD COLUMN     "subject" TEXT NOT NULL;

-- DropTable
DROP TABLE "refresh_token";

-- CreateTable
CREATE TABLE "auth_session" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "kind" "SessionKind" NOT NULL,
    "device" TEXT,
    "ip" TEXT,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_session_token_hash_key" ON "auth_session"("token_hash");

-- CreateIndex
CREATE INDEX "auth_session_user_id_idx" ON "auth_session"("user_id");

-- CreateIndex
CREATE INDEX "auth_session_expires_at_idx" ON "auth_session"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_login_id_key" ON "user"("login_id");

-- CreateIndex
CREATE INDEX "otp_code_subject_purpose_idx" ON "otp_code"("subject", "purpose");

-- AddForeignKey
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

