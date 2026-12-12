import { Logger } from '@nestjs/common';
import type { CodeReview } from '@prisma/client';
import { DomainError } from '../common/domain-error';
import { type StoredReviewCriteria, isStoredReviewCriteria } from './domain/review';

const logger = new Logger('StoredReview');

/**
 * `CodeReview.criteria` gravado, ou erro claro se o formato estiver inválido. O registro é corrompido (a API grava
 * sempre `{ summary, items }`), então não vira `SERVICE_UNAVAILABLE`: o log leva só ids, nunca o conteúdo da revisão.
 */
export function storedCriteriaOf(review: Pick<CodeReview, 'id' | 'challengeRunId' | 'criteria'>): StoredReviewCriteria {
  if (!isStoredReviewCriteria(review.criteria)) {
    logger.error(`CodeReview ${review.id} (ChallengeRun ${review.challengeRunId}) com \`criteria\` em formato inválido; esperado { summary, items[] }`);
    throw new DomainError(500, 'DATA_CORRUPTED', 'Dados da revisão do código corrompidos');
  }
  return review.criteria;
}
