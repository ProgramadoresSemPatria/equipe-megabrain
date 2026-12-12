import type { AttemptStatus } from './attempt-state';
import type { FrozenDeadline } from './deadlines';
import type { Track } from './eligibility';

export type Stage = 'THEORY' | 'CHALLENGE' | 'DEFENSE';
type StageState = 'LOCKED' | 'NOT_STARTED' | 'IN_PROGRESS' | 'PASSED' | 'RETRY_AVAILABLE' | 'FAILED';

export interface AttemptRecord {
  id: string;
  track: Track;
  status: AttemptStatus;
  pausedFrom: AttemptStatus | null;
  theoryTries: number;
  challengeTries: number;
  defenseTries: number;
  theoryScore: number | null;
  challengeScore: number | null;
  defenseScore: number | null;
  frozenDeadlines: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface StageProgress {
  state: StageState;
  tryNumber: number;
  maxTries: 2;
  score: number | null;
  progress: { current: number; total: number } | null;
}

export interface AttemptSummary {
  id: string;
  track: Track;
  status: AttemptStatus;
  pausedFrom: AttemptStatus | null;
  paused: { since: string; frozenRemainingSeconds: number | null } | null;
  startedAt: string;
  currentStage: Stage | null;
  nextDeadlineAt: string | null;
  stages: { theory: StageProgress; challenge: StageProgress; defense: StageProgress };
  challenge: null;
}

const STAGES: Stage[] = ['THEORY', 'CHALLENGE', 'DEFENSE'];

const STAGE_OF: Partial<Record<AttemptStatus, Stage>> = {
  THEORY: 'THEORY',
  CHALLENGE: 'CHALLENGE',
  ANALYZING: 'CHALLENGE',
  DEFENSE: 'DEFENSE',
  EVALUATING: 'DEFENSE',
};

// ATT-09/ATT-10: sem coluna pausedAt; em PAUSED a última escrita na Attempt é a própria pausa.
// O prazo ativo é o mais próximo de vencer entre os congelados.
export function pausedInfo(attempt: Pick<AttemptRecord, 'frozenDeadlines' | 'updatedAt'>): NonNullable<AttemptSummary['paused']> {
  const frozen = (attempt.frozenDeadlines ?? []) as FrozenDeadline[];
  const remaining = frozen.map((d) => d.remainingMs);
  return {
    since: attempt.updatedAt.toISOString(),
    frozenRemainingSeconds: remaining.length ? Math.ceil(Math.min(...remaining) / 1000) : null,
  };
}

/**
 * Resumo da tentativa (contrato `AttemptSummary`) só com o que a própria
 * Attempt guarda. Progresso, prazos e o resumo do desafio vêm das sessões de
 * cada etapa, preenchidos junto com elas.
 */
export function attemptSummary(attempt: AttemptRecord): AttemptSummary {
  const effective = attempt.status === 'PAUSED' ? attempt.pausedFrom : attempt.status;
  const currentStage = effective ? (STAGE_OF[effective] ?? null) : null;
  const tries = [attempt.theoryTries, attempt.challengeTries, attempt.defenseTries];
  const scores = [attempt.theoryScore, attempt.challengeScore, attempt.defenseScore];
  // Em FAILED, a etapa reprovada é a última que chegou a ser tentada.
  const failedAt = attempt.status === 'FAILED' ? tries.reduce((last, n, i) => (n > 0 ? i : last), -1) : -1;
  const current = currentStage ? STAGES.indexOf(currentStage) : failedAt;

  const stage = (i: number): StageProgress => {
    let state: StageState;
    if (attempt.status === 'APPROVED' || i < current) state = 'PASSED';
    else if (i > current) state = 'LOCKED';
    else if (i === failedAt) state = 'FAILED';
    else state = tries[i] === 0 ? 'NOT_STARTED' : 'IN_PROGRESS';
    return { state, tryNumber: tries[i]!, maxTries: 2, score: scores[i] ?? null, progress: null };
  };

  return {
    id: attempt.id,
    track: attempt.track,
    status: attempt.status,
    pausedFrom: attempt.pausedFrom,
    paused: attempt.status === 'PAUSED' ? pausedInfo(attempt) : null,
    startedAt: attempt.createdAt.toISOString(),
    currentStage,
    nextDeadlineAt: null,
    stages: { theory: stage(0), challenge: stage(1), defense: stage(2) },
    challenge: null,
  };
}
