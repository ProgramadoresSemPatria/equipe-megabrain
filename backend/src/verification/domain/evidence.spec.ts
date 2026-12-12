import { describe, expect, it } from 'vitest';
import type { StoredEvaluation, StoredTurn } from '../../defense/domain/defense';
import { type EvidenceSource, buildEvidence } from './evidence';

const turn = (index: number, answered: boolean): StoredTurn => ({
  index,
  question: `Pergunta ${index}?`,
  anchor: { path: 'src/a.py', startLine: 1, endLine: 2 },
  answer: answered ? `Resposta ${index}` : '',
  answeredAt: answered ? '2026-12-12T15:00:00Z' : null,
  expired: !answered,
  locale: 'pt',
});

const evaluation: StoredEvaluation = {
  score: 86,
  criteria: [{ id: 'CODE_UNDERSTANDING', label: { pt: 'Código', en: 'Code' }, score: 23, maxScore: 25, justification: 'ok', quotes: [{ turnIndex: 1, text: 'trecho' }] }],
  turnAssessments: [{ turnIndex: 1, assessment: 'Justificou bem.' }],
};

const source: EvidenceSource = {
  scores: { theory: 87, challenge: 78, defense: 86 },
  theory: { answers: [{ correct: true }, { correct: false }, { correct: true }], totalQuestions: 3 },
  run: {
    repoUrl: 'https://github.com/a/b',
    finalSha: 'a'.repeat(40),
    review: { score: 18, criteria: { summary: 'Boa separação.', items: [{ id: 'DESIGN', label: { pt: 'Design', en: 'Design' }, score: 6, maxScore: 10, justification: 'j', citations: [] }] } },
  },
  steps: [{ number: 1, title: { pt: 'Primeira', en: 'First' } }, { number: 2, title: null }],
  submissions: [
    { step: 1, status: 'REJECTED_TESTS', testResults: [{ name: 'test_a', passed: false }], createdAt: new Date('2026-12-12T14:30:00Z') },
    { step: 1, status: 'ACCEPTED', testResults: [{ name: 'test_a', passed: true }, { name: 'test_b', passed: false }], createdAt: new Date('2026-12-12T14:40:00Z') },
  ],
  defense: { evaluation, turns: [turn(2, false), turn(1, true), { ...turn(3, true), answeredAt: null, expired: false }] },
  timeline: [
    { kind: 'DEFENSE_DONE', at: new Date('2026-12-12T15:40:00Z'), data: { score: 86 } },
    { kind: 'ATTEMPT_STARTED', at: new Date('2026-12-12T13:58:00Z'), data: null },
    { kind: 'TAB_SWITCH', at: new Date('2026-12-12T14:00:00Z'), data: null },
  ],
};

describe('evidências da verificação', () => {
  it('VER-11 a linha do tempo repassa só os campos permitidos de cada tipo de evento', () => {
    const at = new Date('2026-12-12T15:40:00Z');
    const { timeline } = buildEvidence({ ...source, timeline: [
      { kind: 'STEP_ACCEPTED', at, data: { step: 1, sha: 'abc', tabSwitches: 3 } },
      { kind: 'REPO_CREATED', at, data: { integrity: 'x' } },
      { kind: 'DEFENSE_DONE', at, data: { signals: [1] } },
    ] }, 'pt');

    expect(timeline.map((e) => e.data)).toEqual([{ step: 1, sha: 'abc' }, null, null]);
  });

  it('VER-09 e VER-11 THEORY_DONE, REPO_CREATED e CHALLENGE_CLOSED mostram só o mínimo e nada de questões nem de sinais de integridade', () => {
    const at = new Date('2026-12-12T15:40:00Z');
    const sensitive = { questions: [{ id: 'q1', correct: 'b' }], answers: ['a'], questionIds: ['q1'], tabSwitches: 3, signals: [{ kind: 'TAB_SWITCH' }], integrity: { x: 1 }, hasIntegritySignals: true };
    const { timeline } = buildEvidence({ ...source, timeline: [
      { kind: 'THEORY_DONE', at, data: { score: 87, ...sensitive } },
      { kind: 'REPO_CREATED', at: new Date(at.getTime() + 1), data: { repoUrl: 'https://github.com/a/b', ...sensitive } },
      { kind: 'CHALLENGE_CLOSED', at: new Date(at.getTime() + 2), data: { reason: 'DEADLINE', finalSha: 'a'.repeat(40), stepsDone: 2, ...sensitive } },
    ] }, 'pt');

    expect(timeline.map((e) => e.data)).toEqual([{ score: 87 }, null, { reason: 'DEADLINE', finalSha: 'a'.repeat(40), stepsDone: 2 }]);
    const body = JSON.stringify(timeline);
    for (const leak of ['questions', 'questionIds', 'tabSwitches', 'signals', 'integrity', 'TAB_SWITCH', 'repoUrl']) expect(body).not.toContain(leak);
  });

  it('VER-11 um campo permitido que traga objeto ou lista não leva o conteúdo junto', () => {
    const at = new Date('2026-12-12T15:40:00Z');
    const { timeline } = buildEvidence({ ...source, timeline: [
      { kind: 'CHALLENGE_CLOSED', at, data: { reason: { signals: ['TAB_SWITCH'] }, finalSha: ['x'], stepsDone: 2 } },
      { kind: 'THEORY_DONE', at: new Date(at.getTime() + 1), data: { score: { questions: ['q1'] } } },
    ] }, 'pt');

    expect(timeline.map((e) => e.data)).toEqual([{ stepsDone: 2 }, null]);
  });

  it('VER-10 da teoria só saem a nota, o peso e a contagem de acertos', () => {
    expect(buildEvidence(source, 'pt').theory).toEqual({ score: 87, weight: 0.2, correctCount: 2, total: 3 });
  });

  it('VER-05 e VER-06 o desafio traz repositório, SHA, nota dos testes e da revisão e a revisão por critério', () => {
    const { challenge } = buildEvidence(source, 'pt');

    expect(challenge).toMatchObject({ score: 78, weight: 0.4, testsScore: 60, reviewScore: 18, repoUrl: 'https://github.com/a/b', finalSha: 'a'.repeat(40) });
    expect(challenge.review.criteria[0]).toMatchObject({ id: 'DESIGN', label: 'Design', score: 6, justification: 'j' });
  });

  it('VER-07 cada etapa mostra nome e resultado dos testes da submissão aceita, sem código', () => {
    const { steps } = buildEvidence(source, 'en').challenge;

    expect(steps[0]).toEqual({ number: 1, title: 'First', passed: 1, total: 2, tests: [{ name: 'test_a', passed: true }, { name: 'test_b', passed: false }] });
    expect(steps[1]).toEqual({ number: 2, title: 'Step 2', passed: 0, total: 0, tests: [] });
  });

  it('VER-08 a defesa traz perguntas já encerradas, em ordem, com a resposta e a justificativa da IA', () => {
    const { turns } = buildEvidence(source, 'pt').defense;

    expect(turns.map((t) => [t.index, t.answer, t.assessment])).toEqual([[1, 'Resposta 1', 'Justificou bem.'], [2, '', '']]);
  });

  it('VER-09 a linha do tempo sai em ordem e só com os tipos do contrato', () => {
    const { timeline } = buildEvidence(source, 'pt');

    expect(timeline).toEqual([
      { kind: 'ATTEMPT_STARTED', at: '2026-12-12T13:58:00.000Z', data: null },
      { kind: 'DEFENSE_DONE', at: '2026-12-12T15:40:00.000Z', data: { score: 86 } },
    ]);
  });
});
