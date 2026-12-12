import { createHash } from 'node:crypto';

export const THEORY_QUESTION_COUNT = 15;

/** O banco ativo da trilha tem menos questões que o mínimo para sortear a teoria. */
export class InsufficientQuestionBankError extends Error {
  constructor(
    public readonly available: number,
    public readonly minimum: number,
  ) {
    super(`Banco com ${available} questões; mínimo ${minimum}`);
    this.name = 'InsufficientQuestionBankError';
  }
}

export interface QuestionRef {
  id: string;
}

export interface TheoryAnswer {
  correct: boolean;
}

// PRNG determinístico (mulberry32) semeado por SHA-256 da seed textual.
function rng(seed: string): () => number {
  let a = createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fisher-Yates sem alterar a entrada.
function shuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  const random = rng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

// A refação usa outra seed (ex.: `${attemptId}:${tries}`) e sorteia um novo conjunto (THEO-10).
export function drawQuestions<T extends QuestionRef>(
  bank: readonly T[],
  seed: string,
  n = THEORY_QUESTION_COUNT,
): T[] {
  const minimum = Math.max(40, n);
  if (bank.length < minimum) throw new InsufficientQuestionBankError(bank.length, minimum);
  return shuffle(bank, seed).slice(0, n);
}

export function shuffleOptions<T>(options: readonly T[], seed: string, questionId: string): T[] {
  return shuffle(options, `${seed}:${questionId}`);
}

export function scoreTheory(answers: readonly TheoryAnswer[]): number {
  if (answers.length > THEORY_QUESTION_COUNT) {
    throw new RangeError(`A teoria aceita no máximo ${THEORY_QUESTION_COUNT} respostas`);
  }
  const hits = answers.filter((a) => a.correct).length;
  return Math.round((hits / THEORY_QUESTION_COUNT) * 100);
}
