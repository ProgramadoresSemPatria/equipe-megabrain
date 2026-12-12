import type { SubmissionVerdict } from './submission';

export interface StoredTest {
  name: string;
  passed: boolean;
}

/** O que o `StepSubmission` guarda de um veredito do `judgeSubmission` (status do contrato, arquivos e testes). */
export interface SubmissionOutcome {
  status: 'PENDING_PIPELINE' | 'PIPELINE_NOT_FOUND' | 'REJECTED_FILES' | 'REJECTED_TESTS' | 'ACCEPTED';
  forbiddenFiles: string[] | null;
  tests: StoredTest[] | null;
}

/**
 * O contrato só tem 5 status de envio. Run de outro workflow, de runner próprio, sem artefato ou fora do prazo
 * (`REJECTED_RUN`, `IGNORED_LATE`) não provam nenhum teste: valem como etapa reprovada, com todos os testes da
 * etapa como não passados (o grader também conta um teste que não chega a rodar como reprovado).
 */
export function outcomeOf(verdict: SubmissionVerdict, expectedTests: readonly string[], results: StoredTest[] | null): SubmissionOutcome {
  const allFailed = expectedTests.map((name) => ({ name, passed: false }));
  switch (verdict.status) {
    case 'PENDING_PIPELINE':
    case 'PIPELINE_NOT_FOUND':
      return { status: verdict.status, forbiddenFiles: null, tests: null };
    case 'REJECTED_FILES':
      return { status: 'REJECTED_FILES', forbiddenFiles: verdict.forbiddenFiles, tests: null };
    case 'ACCEPTED':
      return { status: 'ACCEPTED', forbiddenFiles: null, tests: results };
    case 'REJECTED_TESTS':
      return { status: 'REJECTED_TESTS', forbiddenFiles: null, tests: results };
    default:
      return { status: 'REJECTED_TESTS', forbiddenFiles: null, tests: allFailed };
  }
}

const quote = (file: string) => `'${file.replaceAll("'", "'\\''")}'`;

/** Comando para o candidato desfazer os arquivos proibidos, com cada nome entre aspas (o nome vem do repositório dele). */
export function revertCommand(baseSha: string | null, forbiddenFiles: readonly string[]): string | null {
  return baseSha && forbiddenFiles.length ? `git checkout ${baseSha} -- ${forbiddenFiles.map(quote).join(' ')}` : null;
}

export interface SubmissionRow {
  id: string;
  step: number;
  sha: string;
  status: SubmissionOutcome['status'];
  createdAt: Date;
  decidedAt: Date | null;
  forbiddenFiles: unknown;
  testResults: unknown;
}

/** `StepSubmission` do contrato (CHAL-10, CHAL-13). */
export function submissionView(row: SubmissionRow, baseSha: string | null) {
  const forbiddenFiles = (row.forbiddenFiles as string[] | null) ?? [];
  const tests = (row.testResults as StoredTest[] | null) ?? [];
  return {
    id: row.id,
    step: row.step,
    sha: row.sha,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    forbiddenFiles,
    revertCommand: revertCommand(baseSha, forbiddenFiles),
    tests,
    passedCount: tests.length ? tests.filter((t) => t.passed).length : null,
    totalCount: tests.length ? tests.length : null,
  };
}

export type ChallengeStatus = 'PROVISIONING' | 'PROVISION_FAILED' | 'IN_PROGRESS' | 'CLOSED' | 'PASSED' | 'RETRY_AVAILABLE' | 'FAILED';

interface StatusInput {
  provisionStatus: string;
  closedAt: Date | null;
  attemptStatus: string;
  challengeScore: number | null;
}

/**
 * Status do desafio no contrato. Fechado, fica `CLOSED` até a análise decidir (a nota só existe depois dela);
 * depois: nota >= 60 passa, a 2ª reprovação encerra a tentativa e a 1ª libera a refação (ATT-06, ATT-07).
 */
export function challengeStatus({ provisionStatus, closedAt, attemptStatus, challengeScore }: StatusInput, passMark: number): ChallengeStatus {
  if (closedAt) {
    if (['ANALYZING', 'PAUSED'].includes(attemptStatus) || challengeScore === null) return 'CLOSED';
    if (challengeScore >= passMark) return 'PASSED';
    return attemptStatus === 'FAILED' ? 'FAILED' : 'RETRY_AVAILABLE';
  }
  return provisionStatus === 'FAILED' ? 'PROVISION_FAILED' : provisionStatus === 'PENDING' ? 'PROVISIONING' : 'IN_PROGRESS';
}

/** `LOCKED` até a etapa anterior concluir; a etapa seguinte à última concluída fica em andamento (mesmo com o desafio fechado). */
export function stepState(step: number, stepsDone: number): 'DONE' | 'IN_PROGRESS' | 'LOCKED' {
  return step <= stepsDone ? 'DONE' : step === stepsDone + 1 ? 'IN_PROGRESS' : 'LOCKED';
}
