import { describe, expect, it } from 'vitest';
import { InsufficientQuestionBankError, drawQuestions, scoreTheory, shuffleOptions } from './theory';

const bank = Array.from({ length: 40 }, (_, i) => ({ id: `q${i}` }));
const ids = (qs: { id: string }[]) => qs.map((q) => q.id);

describe('theory', () => {
  it('THEO-01 sorteia 15 questões distintas do banco', () => {
    const drawn = drawQuestions(bank, 'seed-a');
    expect(drawn).toHaveLength(15);
    expect(new Set(ids(drawn)).size).toBe(15);
    expect(drawn.every((q) => bank.includes(q))).toBe(true);
  });

  it('THEO-01 o sorteio é determinístico pela seed', () => {
    expect(ids(drawQuestions(bank, 'seed-a'))).toEqual(ids(drawQuestions(bank, 'seed-a')));
    expect(ids(drawQuestions(bank, 'seed-a'))).not.toEqual(ids(drawQuestions(bank, 'seed-b')));
  });

  it('THEO-01 exige ao menos 40 questões para sortear as 15', () => {
    expect(() => drawQuestions(bank.slice(0, 39), 'seed-a')).toThrow(InsufficientQuestionBankError);
    expect(() => drawQuestions([], 'seed-a')).toThrow(InsufficientQuestionBankError);
    expect(drawQuestions(bank, 'seed-a')).toHaveLength(15);
  });

  it('THEO-10 a refação, com outra seed, sorteia um novo conjunto', () => {
    const first = new Set(ids(drawQuestions(bank, 'attempt-1:1')));
    const second = new Set(ids(drawQuestions(bank, 'attempt-1:2')));
    expect([...second].some((id) => !first.has(id))).toBe(true);
  });

  it('THEO-02 embaralha as alternativas por candidato sem perder nenhuma', () => {
    const options = ['a', 'b', 'c', 'd'];
    const one = shuffleOptions(options, 'user-1', 'q1');
    expect([...one].sort()).toEqual(options);
    expect(shuffleOptions(options, 'user-1', 'q1')).toEqual(one);
    const orders = new Set(
      Array.from({ length: 20 }, (_, i) => shuffleOptions(options, `user-${i}`, 'q1').join()),
    );
    expect(orders.size).toBeGreaterThan(1);
    expect(options).toEqual(['a', 'b', 'c', 'd']);
  });

  it('THEO-07 nota = acertos / 15 × 100, e questão expirada conta como erro', () => {
    const hits = (n: number) => Array.from({ length: n }, () => ({ correct: true }));
    expect(scoreTheory(hits(15))).toBe(100);
    expect(scoreTheory(hits(9))).toBe(60);
    expect(scoreTheory(hits(8))).toBe(53);
    expect(scoreTheory([])).toBe(0);
  });

  it('THEO-08 a nota 60 é o limite: 9 acertos passam, 8 não', () => {
    const hits = (n: number) => Array.from({ length: n }, () => ({ correct: true }));
    expect(scoreTheory(hits(9))).toBeGreaterThanOrEqual(60);
    expect(scoreTheory(hits(8))).toBeLessThan(60);
  });

  it('THEO-07 rejeita uma 16ª resposta mesmo que ela esteja errada', () => {
    const answers = Array.from({ length: 16 }, (_, i) => ({ correct: i < 15 }));
    expect(() => scoreTheory(answers)).toThrow(RangeError);
  });
});
