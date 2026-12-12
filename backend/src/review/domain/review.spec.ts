import { describe, expect, it } from 'vitest';
import { type ReviewResult, assertReviewConsistent, isStoredReviewCriteria, reviewSummary, toStoredCriteria } from './review';

const cite = [{ path: 'src/a.py', startLine: 1, endLine: 2 }];
const review = (scores: [number, number, number, number], total = scores.reduce((a, b) => a + b, 0)): ReviewResult => ({
  score: total,
  summary: 'Resumo',
  criteria: (['CORRECTNESS', 'DESIGN', 'READABILITY', 'TRACK_SPECIFIC'] as const).map((id, i) => ({
    id,
    score: scores[i]!,
    maxScore: 10,
    justification: `Justificativa ${id}`,
    citations: cite,
  })),
});

describe('assertReviewConsistent', () => {
  it('REV-02 aceita 4 critérios cuja soma é a nota de 0 a 40', () => {
    expect(() => assertReviewConsistent(review([5, 6, 3, 4]))).not.toThrow();
  });

  it('REV-02 recusa nota que não é a soma dos critérios', () => {
    expect(() => assertReviewConsistent(review([5, 6, 3, 4], 19))).toThrow(/soma/);
  });

  it('REV-07 recusa critério repetido, ausente ou fora de 0 a 10', () => {
    const duplicated = review([5, 6, 3, 4]);
    duplicated.criteria[3]!.id = 'DESIGN';
    expect(() => assertReviewConsistent(duplicated)).toThrow(/Critério inválido/);
    expect(() => assertReviewConsistent({ ...review([5, 6, 3, 4]), criteria: review([5, 6, 3, 4]).criteria.slice(0, 3) })).toThrow(/incompleta/);
    expect(() => assertReviewConsistent(review([11, 6, 3, 4]))).toThrow(/Critério inválido/);
  });
});

describe('reviewSummary', () => {
  it('REV-07 rotula a base comum e o critério da trilha no idioma pedido', () => {
    const stored = toStoredCriteria(review([5, 6, 3, 4]), { pt: 'Avaliação e custo do uso de LLM', en: 'LLM evaluation and cost' });

    const pt = reviewSummary(18, stored, 'pt');
    const en = reviewSummary(18, stored, 'en');

    expect(pt.criteria.map((c) => c.label)).toEqual(['Corretude e casos de borda', 'Design e organização', 'Legibilidade e tratamento de erros', 'Avaliação e custo do uso de LLM']);
    expect(en.criteria[3]!.label).toBe('LLM evaluation and cost');
    expect(pt).toMatchObject({ score: 18, maxScore: 40, summary: 'Resumo' });
    expect(pt.criteria[0]).toMatchObject({ id: 'CORRECTNESS', score: 5, maxScore: 10, citations: cite });
  });
});

describe('isStoredReviewCriteria', () => {
  it('REV-02 aceita o formato que o job grava e recusa lista solta, resumo ausente ou critério incompleto', () => {
    const stored = toStoredCriteria(review([5, 6, 3, 4]), { pt: 'Critério da trilha', en: 'Track criterion' });
    expect(isStoredReviewCriteria(stored)).toBe(true);
    expect(isStoredReviewCriteria(stored.items)).toBe(false);
    expect(isStoredReviewCriteria({ items: stored.items })).toBe(false);
    expect(isStoredReviewCriteria({ summary: '', items: [{ ...stored.items[0], label: 'sem idiomas' }] })).toBe(false);
    expect(isStoredReviewCriteria(null)).toBe(false);
  });
});
