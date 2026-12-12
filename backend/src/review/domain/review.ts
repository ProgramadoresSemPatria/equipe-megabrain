import { MAX_REVIEW_SCORE } from '../../results/domain/scores';

export type Locale = 'pt' | 'en';
export interface Text {
  pt: string;
  en: string;
}

export type ReviewCriterionId = 'CORRECTNESS' | 'DESIGN' | 'READABILITY' | 'TRACK_SPECIFIC';

export interface CodeCitation {
  path: string;
  startLine: number;
  endLine: number;
}

/** Resposta do `/v1/review` que o backend usa (subconjunto do contrato do `ai`). */
export interface ReviewResult {
  criteria: Array<{ id: ReviewCriterionId; score: number; maxScore: number; justification: string; citations: CodeCitation[] }>;
  score: number;
  summary: string;
}

/** Critério como fica gravado em `CodeReview.criteria.items`: com o rótulo nos dois idiomas. */
export interface StoredCriterion {
  id: ReviewCriterionId;
  label: Text;
  score: number;
  maxScore: number;
  justification: string;
  citations: CodeCitation[];
}

/** `CodeReview.criteria`: o resumo da revisão e os critérios (o schema não tem coluna própria para o resumo). */
export interface StoredReviewCriteria {
  summary: string;
  items: StoredCriterion[];
}

// A base comum da rubrica fica no `ai`; os rótulos exibidos ao candidato, aqui (REV-07).
export const BASE_CRITERION_LABELS: Record<Exclude<ReviewCriterionId, 'TRACK_SPECIFIC'>, Text> = {
  CORRECTNESS: { pt: 'Corretude e casos de borda', en: 'Correctness and edge cases' },
  DESIGN: { pt: 'Design e organização', en: 'Design and organization' },
  READABILITY: { pt: 'Legibilidade e tratamento de erros', en: 'Readability and error handling' },
};

const CRITERION_IDS: readonly ReviewCriterionId[] = ['CORRECTNESS', 'DESIGN', 'READABILITY', 'TRACK_SPECIFIC'];
const CRITERION_MAX = 10;

/**
 * O `ai` soma a nota; o backend confere antes de gravar (design.md). Os 4 critérios da REV-07 precisam
 * vir uma vez cada, de 0 a 10, e a soma precisa ser a nota de 0 a 40.
 */
export function assertReviewConsistent(review: ReviewResult): void {
  const seen = new Set<string>();
  let sum = 0;
  for (const c of review.criteria) {
    if (!CRITERION_IDS.includes(c.id) || seen.has(c.id) || c.maxScore !== CRITERION_MAX || !Number.isInteger(c.score) || c.score < 0 || c.score > CRITERION_MAX) {
      throw new Error(`Critério inválido na revisão: ${c.id}`);
    }
    seen.add(c.id);
    sum += c.score;
  }
  if (seen.size !== CRITERION_IDS.length) throw new Error('Revisão incompleta');
  if (sum !== review.score || review.score > MAX_REVIEW_SCORE) throw new Error(`Nota da revisão (${review.score}) difere da soma dos critérios (${sum})`);
}

export function toStoredCriteria(review: ReviewResult, trackLabel: Text): StoredReviewCriteria {
  return {
    summary: review.summary,
    items: review.criteria.map((c) => ({
      id: c.id,
      label: c.id === 'TRACK_SPECIFIC' ? trackLabel : BASE_CRITERION_LABELS[c.id],
      score: c.score,
      maxScore: c.maxScore,
      justification: c.justification,
      citations: c.citations,
    })),
  };
}

/** `ReviewSummary` do contrato (REV-02, REV-07), reaproveitado pelo resultado (RES-04) e pela verificação (VER-*). */
export function reviewSummary(score: number, stored: StoredReviewCriteria, locale: Locale) {
  return {
    score,
    maxScore: MAX_REVIEW_SCORE,
    summary: stored.summary,
    criteria: stored.items.map(({ label, ...rest }) => ({ ...rest, label: label[locale] })),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is Text => isRecord(value) && typeof value.pt === 'string' && typeof value.en === 'string';

/** Confere o formato gravado em `CodeReview.criteria` (JSON sem tipo no banco) antes de usá-lo para montar a resposta. */
export function isStoredReviewCriteria(value: unknown): value is StoredReviewCriteria {
  return (
    isRecord(value) &&
    typeof value.summary === 'string' &&
    Array.isArray(value.items) &&
    value.items.every(
      (c) => isRecord(c) && typeof c.id === 'string' && isText(c.label) && typeof c.score === 'number' && typeof c.maxScore === 'number' && typeof c.justification === 'string' && Array.isArray(c.citations),
    )
  );
}

export const EMPTY_REVIEW: StoredReviewCriteria = { summary: '', items: [] };
