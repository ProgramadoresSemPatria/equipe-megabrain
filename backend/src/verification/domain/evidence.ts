import { type StoredEvaluation, type StoredTurn, evaluationView } from '../../defense/domain/defense';
import { STAGE_WEIGHTS } from '../../results/domain/scores';
import { type Locale, type StoredReviewCriteria, type Text, reviewSummary } from '../../review/domain/review';

/** Tipos de evento da linha do tempo que o contrato expõe (VER-09). */
export const TIMELINE_KINDS = ['ATTEMPT_STARTED', 'THEORY_DONE', 'REPO_CREATED', 'STEP_ACCEPTED', 'CHALLENGE_CLOSED', 'DEFENSE_DONE', 'CERT_ISSUED'] as const;

/**
 * Campos de `data` que cada tipo de evento pode mostrar publicamente; o resto é descartado (VER-11).
 * Só entra o que a página já mostra em outro lugar (VER-05, VER-06, VER-10): a nota da teoria, o SHA final e como o
 * desafio terminou (`reason`, `stepsDone`, que a página também conta pelos `STEP_ACCEPTED`). `REPO_CREATED` leva só o
 * horário: o repositório (`repoUrl`) já está em `evidence.challenge`. Nada de questões da teoria nem de sinais de integridade.
 */
const TIMELINE_DATA_FIELDS: Record<(typeof TIMELINE_KINDS)[number], readonly string[]> = {
  ATTEMPT_STARTED: ['track'],
  THEORY_DONE: ['score'],
  REPO_CREATED: [],
  STEP_ACCEPTED: ['step', 'sha'],
  CHALLENGE_CLOSED: ['reason', 'finalSha', 'stepsDone'],
  DEFENSE_DONE: ['score'],
  CERT_ISSUED: ['track'],
};

function publicData(kind: (typeof TIMELINE_KINDS)[number], data: unknown): Record<string, unknown> | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  // Só valores simples: um objeto ou lista dentro de um campo permitido levaria junto o que não foi liberado.
  const isPlain = (value: unknown) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
  const picked = Object.fromEntries(TIMELINE_DATA_FIELDS[kind].filter((field) => isPlain(record[field])).map((field) => [field, record[field]]));
  return Object.keys(picked).length > 0 ? picked : null;
}

export interface EvidenceSource {
  scores: { theory: number; challenge: number; defense: number };
  theory: { answers: Array<{ correct: boolean }>; totalQuestions: number };
  run: { repoUrl: string; finalSha: string; review: { score: number; criteria: StoredReviewCriteria } };
  /** Etapas do desafio, com título nos dois idiomas, quando o conteúdo da trilha estiver disponível. */
  steps: Array<{ number: number; title: Text | null }>;
  submissions: Array<{ step: number; status: string; testResults: unknown; createdAt: Date }>;
  defense: { evaluation: StoredEvaluation; turns: StoredTurn[] };
  timeline: Array<{ kind: string; at: Date; data: unknown }>;
}

interface TestResult {
  name: string;
  passed: boolean;
}

const testResults = (value: unknown): TestResult[] =>
  Array.isArray(value) ? value.filter((t): t is TestResult => typeof t?.name === 'string' && typeof t?.passed === 'boolean').map(({ name, passed }) => ({ name, passed })) : [];

/** A submissão que vale para a etapa: a última aceita; sem nenhuma aceita, a última enviada. */
function submissionOf(step: number, submissions: EvidenceSource['submissions']) {
  const mine = submissions.filter((s) => s.step === step).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return mine.find((s) => s.status === 'ACCEPTED') ?? mine[0];
}

/**
 * Evidências da verificação pública (VER-05..10), montadas só a partir do que está no banco (VER-13).
 * Da teoria sai apenas a nota e a contagem, nunca as questões (VER-10); sinais de integridade nem entram na entrada (VER-11).
 */
export function buildEvidence(source: EvidenceSource, locale: Locale) {
  const review = reviewSummary(source.run.review.score, source.run.review.criteria, locale);
  const closed = source.defense.turns.filter((t) => t.answeredAt !== null || t.expired).sort((a, b) => a.index - b.index);
  return {
    theory: {
      score: source.scores.theory,
      weight: STAGE_WEIGHTS.theory,
      correctCount: source.theory.answers.filter((a) => a.correct).length,
      total: source.theory.totalQuestions,
    },
    challenge: {
      score: source.scores.challenge,
      weight: STAGE_WEIGHTS.challenge,
      testsScore: source.scores.challenge - review.score,
      reviewScore: review.score,
      repoUrl: source.run.repoUrl,
      finalSha: source.run.finalSha,
      steps: source.steps.map(({ number, title }) => {
        const tests = testResults(submissionOf(number, source.submissions)?.testResults);
        return { number, title: title?.[locale] ?? `${locale === 'pt' ? 'Etapa' : 'Step'} ${number}`, passed: tests.filter((t) => t.passed).length, total: tests.length, tests };
      }),
      review,
    },
    defense: {
      score: source.scores.defense,
      weight: STAGE_WEIGHTS.defense,
      evaluation: evaluationView(source.defense.evaluation, locale),
      turns: closed.map((t) => ({
        index: t.index,
        question: t.question,
        anchor: t.anchor,
        answer: t.answer,
        assessment: source.defense.evaluation.turnAssessments.find((a) => a.turnIndex === t.index)?.assessment ?? '',
      })),
    },
    timeline: source.timeline
      .filter((e) => (TIMELINE_KINDS as readonly string[]).includes(e.kind))
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map((e) => ({ kind: e.kind as (typeof TIMELINE_KINDS)[number], at: e.at.toISOString(), data: publicData(e.kind as (typeof TIMELINE_KINDS)[number], e.data) })),
  };
}
