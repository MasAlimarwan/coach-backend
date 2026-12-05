-- CreateEnum
CREATE TYPE "Role" AS ENUM ('EMPLOYEE', 'MANAGER', 'ADMIN');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('DRAFT', 'COMPLETED');

-- CreateEnum
CREATE TYPE "FeedbackSeverity" AS ENUM ('STRENGTH', 'IMPROVEMENT');

-- CreateEnum
CREATE TYPE "RecommendationStatus" AS ENUM ('SUGGESTED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('AUDIO', 'ANALYTICS');

-- CreateTable
CREATE TABLE "organization" (
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "app_user" (
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "app_user_role" (
    "user_id" UUID NOT NULL,
    "role" "Role" NOT NULL,

    CONSTRAINT "app_user_role_pkey" PRIMARY KEY ("user_id","role")
);

-- CreateTable
CREATE TABLE "team" (
    "team_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_pkey" PRIMARY KEY ("team_id")
);

-- CreateTable
CREATE TABLE "team_membership" (
    "team_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "membership_role" TEXT NOT NULL DEFAULT 'member',
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_membership_pkey" PRIMARY KEY ("team_id","user_id")
);

-- CreateTable
CREATE TABLE "exercise" (
    "exercise_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "difficulty_level" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exercise_pkey" PRIMARY KEY ("exercise_id")
);

-- CreateTable
CREATE TABLE "practice_session" (
    "practice_session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "exercise_id" UUID NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'DRAFT',
    "language_code" TEXT NOT NULL DEFAULT 'id-ID',
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practice_session_pkey" PRIMARY KEY ("practice_session_id")
);

-- CreateTable
CREATE TABLE "session_audio" (
    "audio_id" UUID NOT NULL,
    "practice_session_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "duration_seconds" DOUBLE PRECISION,
    "purge_after" TIMESTAMP(3),
    "purged_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_audio_pkey" PRIMARY KEY ("audio_id")
);

-- CreateTable
CREATE TABLE "transcription" (
    "transcription_id" UUID NOT NULL,
    "practice_session_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "model_version" TEXT NOT NULL,
    "transcript_text" TEXT NOT NULL,
    "confidence_score" DOUBLE PRECISION,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcription_pkey" PRIMARY KEY ("transcription_id")
);

-- CreateTable
CREATE TABLE "analysis_run" (
    "analysis_run_id" UUID NOT NULL,
    "transcription_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "model_version" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "overall_score" INTEGER NOT NULL,
    "raw_response" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_run_pkey" PRIMARY KEY ("analysis_run_id")
);

-- CreateTable
CREATE TABLE "score_dimension" (
    "score_dimension_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minimum" INTEGER NOT NULL DEFAULT 0,
    "maximum" INTEGER NOT NULL DEFAULT 100,

    CONSTRAINT "score_dimension_pkey" PRIMARY KEY ("score_dimension_id")
);

-- CreateTable
CREATE TABLE "analysis_score" (
    "analysis_score_id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "score_dimension_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "evidence" TEXT,

    CONSTRAINT "analysis_score_pkey" PRIMARY KEY ("analysis_score_id")
);

-- CreateTable
CREATE TABLE "analysis_metric" (
    "analysis_metric_id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "metric_code" TEXT NOT NULL,
    "numeric_value" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "analysis_metric_pkey" PRIMARY KEY ("analysis_metric_id")
);

-- CreateTable
CREATE TABLE "feedback_item" (
    "feedback_item_id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "severity" "FeedbackSeverity" NOT NULL,
    "message" TEXT NOT NULL,

    CONSTRAINT "feedback_item_pkey" PRIMARY KEY ("feedback_item_id")
);

-- CreateTable
CREATE TABLE "recommendation" (
    "recommendation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "exercise_id" UUID NOT NULL,
    "status" "RecommendationStatus" NOT NULL DEFAULT 'SUGGESTED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendation_pkey" PRIMARY KEY ("recommendation_id")
);

-- CreateTable
CREATE TABLE "user_consent" (
    "user_consent_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "consent_type" "ConsentType" NOT NULL,
    "granted" BOOLEAN NOT NULL DEFAULT true,
    "policy_version" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_consent_pkey" PRIMARY KEY ("user_consent_id")
);

-- CreateTable
CREATE TABLE "manager_evaluation" (
    "manager_evaluation_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "evaluator_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "manager_evaluation_pkey" PRIMARY KEY ("manager_evaluation_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_user_organization_id_email_key" ON "app_user"("organization_id", "email");

-- CreateIndex
CREATE INDEX "practice_session_user_id_idx" ON "practice_session"("user_id");

-- CreateIndex
CREATE INDEX "session_audio_purge_after_idx" ON "session_audio"("purge_after");

-- CreateIndex
CREATE UNIQUE INDEX "score_dimension_code_key" ON "score_dimension"("code");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_score_analysis_run_id_score_dimension_id_key" ON "analysis_score"("analysis_run_id", "score_dimension_id");

-- CreateIndex
CREATE INDEX "recommendation_user_id_status_idx" ON "recommendation"("user_id", "status");

-- CreateIndex
CREATE INDEX "user_consent_user_id_consent_type_idx" ON "user_consent"("user_id", "consent_type");

-- AddForeignKey
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_user_role" ADD CONSTRAINT "app_user_role_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_membership" ADD CONSTRAINT "team_membership_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "team"("team_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_membership" ADD CONSTRAINT "team_membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_session" ADD CONSTRAINT "practice_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_session" ADD CONSTRAINT "practice_session_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercise"("exercise_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_audio" ADD CONSTRAINT "session_audio_practice_session_id_fkey" FOREIGN KEY ("practice_session_id") REFERENCES "practice_session"("practice_session_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcription" ADD CONSTRAINT "transcription_practice_session_id_fkey" FOREIGN KEY ("practice_session_id") REFERENCES "practice_session"("practice_session_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_transcription_id_fkey" FOREIGN KEY ("transcription_id") REFERENCES "transcription"("transcription_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_score" ADD CONSTRAINT "analysis_score_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_run"("analysis_run_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_score" ADD CONSTRAINT "analysis_score_score_dimension_id_fkey" FOREIGN KEY ("score_dimension_id") REFERENCES "score_dimension"("score_dimension_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_metric" ADD CONSTRAINT "analysis_metric_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_run"("analysis_run_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_item" ADD CONSTRAINT "feedback_item_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_run"("analysis_run_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_run"("analysis_run_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercise"("exercise_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_consent" ADD CONSTRAINT "user_consent_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manager_evaluation" ADD CONSTRAINT "manager_evaluation_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "app_user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manager_evaluation" ADD CONSTRAINT "manager_evaluation_evaluator_id_fkey" FOREIGN KEY ("evaluator_id") REFERENCES "app_user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
