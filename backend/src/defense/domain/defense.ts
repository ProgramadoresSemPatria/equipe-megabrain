import { MAX_STAGE_TRIES } from '../../attempts/domain/stage-tries';
import { type CriterionScore, PASS_MARK, defenseScore } from '../../results/domain/scores';
import type { Locale, Text } from '../../review/domain/review';

export interface Anchor {
  path: string;
  startLine: number;
  endLine: number;
  snippet?: string;
}

/** Turno guardado em `DefenseSession.turns`: a pergunta aberta tem `answeredAt: null` e `expired: false`. */
export interface StoredTurn {
  index: number;
  question: string;
  anchor: Anchor;
  answer: string;
  answeredAt: string | null;
  expired: boolean;
  /** Idioma em que a pergunta foi gerada; as seguintes e a avaliação seguem o mesmo (a sessão não tem coluna de idioma). */
  locale: Locale;
}

export type DefenseStatus = 'AWAITING_START' | 'IN_PROGRESS' | 'EVALUATING' | 'PASSED' | 'RETRY_AVAILABLE' | 'FAILED';

export interface SessionFacts {
  tryNumber: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  score: number | null;
  totalQuestions: number;
  turns: StoredTurn[];
}

export const isClosed = (turn: StoredTurn) => turn.answeredAt !== null || turn.expired;
export const closedTurns = (turns: StoredTurn[]) => turns.filter(isClosed);
export const openTurn = (turns: StoredTurn[]) => turns.find((turn) => !isClosed(turn));

/** Todas as perguntas já foram respondidas ou venceram: falta só a avaliação. */
export const allTurnsClosed = (turns: StoredTurn[], total: number) => closedTurns(turns).length >= total;

/**
 * Estado da defesa a partir da sessão mais recente. A 2ª janela (DEF-14) nasce aberta depois da
 * reprovação da 1ª; sem ter começado, ela aparece como `RETRY_AVAILABLE`.
 */
export function defenseStatus(session: SessionFacts): DefenseStatus {
  if (session.finishedAt) return session.score !== null && session.score >= PASS_MARK ? 'PASSED' : 'FAILED';
  if (!session.startedAt) return session.tryNumber > 1 ? 'RETRY_AVAILABLE' : 'AWAITING_START';
  return allTurnsClosed(session.turns, session.totalQuestions) ? 'EVALUATING' : 'IN_PROGRESS';
}

/** `tryNumber` do contrato: quantas tentativas da defesa já foram usadas (0 antes de começar a 1ª). */
export function usedTries(session: Pick<SessionFacts, 'tryNumber' | 'startedAt' | 'finishedAt'>): number {
  return session.startedAt || session.finishedAt ? session.tryNumber : session.tryNumber - 1;
}

export const outcomeOf = (score: number, tryNumber: number) => (score >= PASS_MARK ? 'ADVANCED' : tryNumber < MAX_STAGE_TRIES ? 'RETRY_AVAILABLE' : 'ATTEMPT_FAILED');

/** Idioma da sessão: o da última pergunta gerada; antes da 1ª, o da requisição que iniciou a defesa. */
export function sessionLocale(turns: StoredTurn[], fallback: Locale = 'pt'): Locale {
  return turns[turns.length - 1]?.locale ?? fallback;
}

// Rubrica fixa da defesa (DEF-08), a mesma nas três trilhas. O `ai` guarda descrições e pesos; aqui só os rótulos exibidos.
export const DEFENSE_RUBRIC: Array<{ id: string; label: Text; weight: number }> = [
  { id: 'CODE_UNDERSTANDING', label: { pt: 'Compreensão do próprio código', en: 'Understanding of own code' }, weight: 0.25 },
  { id: 'DECISION_JUSTIFICATION', label: { pt: 'Justificativa das decisões', en: 'Decision justification' }, weight: 0.25 },
  { id: 'CONCEPT_MASTERY', label: { pt: 'Domínio dos conceitos', en: 'Concept mastery' }, weight: 0.2 },
  { id: 'PROBLEM_IDENTIFICATION', label: { pt: 'Identificar problemas', en: 'Problem identification' }, weight: 0.15 },
  { id: 'IMPROVEMENT_PROPOSALS', label: { pt: 'Propor melhorias', en: 'Improvement proposals' }, weight: 0.15 },
];

export interface EvaluationResult {
  criteria: Array<{ id: string; score: number; maxScore: number; justification: string; quotes: Array<{ turnIndex: number; text: string }> }>;
  score: number;
  turnAssessments: Array<{ turnIndex: number; assessment: string }>;
}

/** `DefenseSession.evaluation`: critérios com rótulo nos dois idiomas, mais a frase de cada pergunta (VER-08). */
export interface StoredEvaluation {
  score: number;
  criteria: Array<{ id: string; label: Text; score: number; maxScore: number; justification: string; quotes: Array<{ turnIndex: number; text: string }> }>;
  turnAssessments: EvaluationResult['turnAssessments'];
}

/**
 * O `ai` soma a nota; o backend confere antes de gravar (DEF-08). `defenseScore` recusa critério
 * repetido, ausente, com peso diferente da rubrica ou fora de 0..maxScore; a soma precisa bater.
 */
export function toStoredEvaluation(result: EvaluationResult): StoredEvaluation {
  const score = defenseScore(result.criteria as CriterionScore[]);
  if (score !== result.score) throw new Error(`Nota da defesa (${result.score}) difere da soma dos critérios (${score})`);
  return {
    score,
    criteria: result.criteria.map((c) => ({ ...c, label: DEFENSE_RUBRIC.find((r) => r.id === c.id)!.label })),
    turnAssessments: result.turnAssessments,
  };
}

/** `DefenseEvaluation` do contrato (DEF-09, RES-04), reaproveitada pelo resultado e pela verificação. */
export function evaluationView(stored: StoredEvaluation, locale: Locale) {
  return { score: stored.score, criteria: stored.criteria.map(({ label, ...rest }) => ({ ...rest, label: label[locale] })) };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is Text => isRecord(value) && typeof value.pt === 'string' && typeof value.en === 'string';

/** Confere o formato gravado em `DefenseSession.evaluation` (JSON sem tipo no banco) antes de montar a resposta. */
export function isStoredEvaluation(value: unknown): value is StoredEvaluation {
  return (
    isRecord(value) &&
    typeof value.score === 'number' &&
    Array.isArray(value.criteria) &&
    value.criteria.every(
      (c) =>
        isRecord(c) &&
        typeof c.id === 'string' &&
        isText(c.label) &&
        typeof c.score === 'number' &&
        typeof c.maxScore === 'number' &&
        typeof c.justification === 'string' &&
        Array.isArray(c.quotes) &&
        c.quotes.every((q) => isRecord(q) && typeof q.turnIndex === 'number' && typeof q.text === 'string'),
    ) &&
    Array.isArray(value.turnAssessments) &&
    value.turnAssessments.every((a) => isRecord(a) && typeof a.turnIndex === 'number' && typeof a.assessment === 'string')
  );
}

/** Confere o formato gravado em `DefenseSession.turns` (JSON sem tipo no banco). */
export function isStoredTurns(value: unknown): value is StoredTurn[] {
  return (
    Array.isArray(value) &&
    value.every(
      (t) =>
        isRecord(t) &&
        typeof t.index === 'number' &&
        typeof t.question === 'string' &&
        isRecord(t.anchor) &&
        typeof t.anchor.path === 'string' &&
        typeof t.anchor.startLine === 'number' &&
        typeof t.anchor.endLine === 'number' &&
        typeof t.answer === 'string' &&
        (t.answeredAt === null || typeof t.answeredAt === 'string') &&
        typeof t.expired === 'boolean',
    )
  );
}
