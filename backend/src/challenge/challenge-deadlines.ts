import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { JobsService } from '../jobs/jobs.service';
import { DEADLINE_CHALLENGE_QUEUE } from '../jobs/queues';
import type { CloseJobData } from './close.job';

const logger = new Logger('ChallengeDeadlines');

/** Id determinístico por execução e versão do prazo, para o pg-boss não duplicar o agendamento. */
function jobId(runId: string, version: number): string {
  const h = createHash('sha256').update(`challenge:${runId}:${version}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** CHAL-05/CHAL-17: agenda o fim do desafio. O job só vale se `version` ainda for a gravada na execução. */
export async function scheduleChallengeDeadline(jobs: JobsService, run: { id: string; attemptId: string; deadlineVersion: number; deadlineAt: Date }) {
  const data: CloseJobData = { attemptId: run.attemptId, runId: run.id, reason: 'DEADLINE', version: run.deadlineVersion };
  try {
    await jobs.send<CloseJobData>(DEADLINE_CHALLENGE_QUEUE, data, { id: jobId(run.id, run.deadlineVersion), startAfter: run.deadlineAt });
  } catch (error) {
    // Sem o job, a leitura do estado ainda aplica o vencimento; não derruba a provisão já gravada.
    logger.error(`falha ao agendar ${DEADLINE_CHALLENGE_QUEUE}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
