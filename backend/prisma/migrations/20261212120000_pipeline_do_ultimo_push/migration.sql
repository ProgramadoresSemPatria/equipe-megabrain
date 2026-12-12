-- Aditiva e nullable: nenhuma linha existente muda e o código antigo ignora as colunas.
-- Reverter: ALTER TABLE "Push" DROP COLUMN "pipeline", DROP COLUMN "pipelineCheckedAt"; ALTER TABLE "StepSubmission" DROP COLUMN "runRejection";
ALTER TABLE "Push" ADD COLUMN "pipeline" JSONB,
ADD COLUMN "pipelineCheckedAt" TIMESTAMP(3);

ALTER TABLE "StepSubmission" ADD COLUMN "runRejection" TEXT;
