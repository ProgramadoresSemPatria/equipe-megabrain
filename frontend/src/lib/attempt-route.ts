import type { Schemas } from '@/lib/api/client';

type AttemptStatus = Schemas['AttemptStatus'];

const ANALYSIS_HREF = '/attempt/analysis';

/** Rota de cada etapa da tentativa (design.md, rotas do web). `PAUSED` depende de `pausedFrom`: use `attemptRoute`. */
export const ATTEMPT_ROUTES: Record<Exclude<AttemptStatus, 'PAUSED'>, string> = {
  THEORY: '/attempt/theory',
  CHALLENGE: '/attempt/challenge',
  ANALYZING: ANALYSIS_HREF,
  DEFENSE: '/attempt/defense',
  EVALUATING: '/attempt/defense',
  APPROVED: '/attempt/result',
  FAILED: '/attempt/result',
};

/**
 * Rota da tela em que a tentativa está. Pausada, vale a etapa de onde ela saiu (`pausedFrom`): o desafio, a
 * análise, a defesa ou a avaliação. Sem `pausedFrom` (não deveria ocorrer), cai na análise, que reencaminha.
 */
export function attemptRoute(status: AttemptStatus, pausedFrom: AttemptStatus | null | undefined): string {
  if (status !== 'PAUSED') {
    return ATTEMPT_ROUTES[status];
  }
  return pausedFrom && pausedFrom !== 'PAUSED' ? ATTEMPT_ROUTES[pausedFrom] : ANALYSIS_HREF;
}
