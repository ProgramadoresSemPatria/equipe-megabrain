import { Logger } from '@nestjs/common';
import type { DefenseSession } from '@prisma/client';
import { DomainError } from '../common/domain-error';
import { type StoredEvaluation, isStoredEvaluation } from './domain/defense';

const logger = new Logger('StoredEvaluation');

/**
 * `DefenseSession.evaluation` gravada, ou erro claro se o formato estiver inválido. O registro é corrompido (a API grava
 * sempre `StoredEvaluation`), então não vira `SERVICE_UNAVAILABLE`: o log leva só ids, nunca o conteúdo da avaliação.
 */
export function storedEvaluationOf(session: Pick<DefenseSession, 'id' | 'attemptId' | 'evaluation'>): StoredEvaluation {
  if (!isStoredEvaluation(session.evaluation)) {
    logger.error(`DefenseSession ${session.id} (Attempt ${session.attemptId}) com \`evaluation\` em formato inválido; esperado { score, criteria[], turnAssessments[] }`);
    throw new DomainError(500, 'DATA_CORRUPTED', 'Dados da avaliação da defesa corrompidos');
  }
  return session.evaluation;
}
