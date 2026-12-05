-- CreateEnum
CREATE TYPE "ProcessingStage" AS ENUM ('IDLE', 'UPLOADED', 'TRANSCRIBING', 'ANALYZING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "app_user" ADD COLUMN     "audio_retention_days" INTEGER;

-- AlterTable
ALTER TABLE "practice_session" ADD COLUMN     "processing_error" TEXT,
ADD COLUMN     "processing_failed_stage" "ProcessingStage",
ADD COLUMN     "processing_stage" "ProcessingStage" NOT NULL DEFAULT 'IDLE',
ADD COLUMN     "processing_updated_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "auth_session" (
    "auth_session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "auth_session_pkey" PRIMARY KEY ("auth_session_id")
);

-- CreateIndex
CREATE INDEX "auth_session_user_id_revoked_at_idx" ON "auth_session"("user_id", "revoked_at");

-- AddForeignKey
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
