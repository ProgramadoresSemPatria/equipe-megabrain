import { describe, expect, it } from 'vitest';
import { challengeStatus, outcomeOf, stepState, revertCommand, submissionView } from './step-submission';

const expected = ['t1', 't2'];
const results = [{ name: 't1', passed: true }, { name: 't2', passed: false }];

describe('T39 resultado do envio de etapa (CHAL-10, CHAL-13, CHAL-15)', () => {
  it('CHAL-10 envio com arquivo proibido guarda a lista e nenhum teste', () => {
    expect(outcomeOf({ status: 'REJECTED_FILES', forbiddenFiles: ['grader/x.py'] }, expected, null)).toEqual({ status: 'REJECTED_FILES', forbiddenFiles: ['grader/x.py'], tests: null });
  });

  it('CHAL-13 teste reprovado guarda os nomes e o resultado de cada teste da etapa', () => {
    expect(outcomeOf({ status: 'REJECTED_TESTS', failedTests: ['t2'] }, expected, results)).toMatchObject({ status: 'REJECTED_TESTS', tests: results });
  });

  it('CHAL-14 envio aceito guarda os testes que passaram', () => {
    const passed = results.map((t) => ({ ...t, passed: true }));

    expect(outcomeOf({ status: 'ACCEPTED' }, expected, passed)).toMatchObject({ status: 'ACCEPTED', tests: passed });
  });

  it('CHAL-11 pipeline rodando ou não encontrado não guarda arquivos nem testes', () => {
    expect(outcomeOf({ status: 'PENDING_PIPELINE' }, expected, null)).toEqual({ status: 'PENDING_PIPELINE', forbiddenFiles: null, tests: null });
    expect(outcomeOf({ status: 'PIPELINE_NOT_FOUND' }, expected, null)).toMatchObject({ status: 'PIPELINE_NOT_FOUND' });
  });

  it('CHAL-12 run recusado (outro workflow, runner próprio, sem artefato) reprova a etapa com todos os testes como não passados', () => {
    for (const verdict of [{ status: 'REJECTED_RUN', reason: 'SELF_HOSTED' } as const, { status: 'IGNORED_LATE' } as const]) {
      expect(outcomeOf(verdict, expected, null)).toEqual({
        status: 'REJECTED_TESTS',
        forbiddenFiles: null,
        tests: [{ name: 't1', passed: false }, { name: 't2', passed: false }],
      });
    }
  });

  it('CHAL-10 o comando de desfazer põe cada arquivo entre aspas, mesmo com aspas no nome', () => {
    expect(revertCommand('c'.repeat(40), ['src/a.py', "src/it's.py"])).toBe(`git checkout ${'c'.repeat(40)} -- 'src/a.py' 'src/it'\\''s.py'`);
    expect(revertCommand('c'.repeat(40), [])).toBeNull();
    expect(revertCommand(null, ['a'])).toBeNull();
  });

  it('CHAL-13 a visão do envio traz testes, contagens e comando de desfazer', () => {
    const view = submissionView(
      { id: 'i', step: 1, sha: 'a'.repeat(40), status: 'REJECTED_TESTS', createdAt: new Date('2026-12-12T14:41:30Z'), decidedAt: new Date('2026-12-12T14:43:00Z'), forbiddenFiles: null, testResults: results },
      'b'.repeat(40),
    );

    expect(view).toMatchObject({ status: 'REJECTED_TESTS', tests: results, passedCount: 1, totalCount: 2, forbiddenFiles: [], revertCommand: null, decidedAt: '2026-12-12T14:43:00.000Z' });
  });
});

describe('T42 estado do desafio (CHAL-05)', () => {
  const closed = new Date();
  const base = { provisionStatus: 'READY', closedAt: null, attemptStatus: 'CHALLENGE', challengeScore: null };

  it('CHAL-05 repositório em criação, com falha ou pronto', () => {
    expect(challengeStatus({ ...base, provisionStatus: 'PENDING' }, 60)).toBe('PROVISIONING');
    expect(challengeStatus({ ...base, provisionStatus: 'FAILED' }, 60)).toBe('PROVISION_FAILED');
    expect(challengeStatus(base, 60)).toBe('IN_PROGRESS');
  });

  it('CHAL-05 fechado, fica CLOSED até a análise dar a nota; depois PASSED, RETRY_AVAILABLE ou FAILED', () => {
    expect(challengeStatus({ ...base, closedAt: closed, attemptStatus: 'ANALYZING' }, 60)).toBe('CLOSED');
    expect(challengeStatus({ ...base, closedAt: closed, attemptStatus: 'DEFENSE', challengeScore: 60 }, 60)).toBe('PASSED');
    expect(challengeStatus({ ...base, closedAt: closed, attemptStatus: 'CHALLENGE', challengeScore: 59 }, 60)).toBe('RETRY_AVAILABLE');
    expect(challengeStatus({ ...base, closedAt: closed, attemptStatus: 'FAILED', challengeScore: 59 }, 60)).toBe('FAILED');
  });

  it('CHAL-05 as etapas concluídas ficam DONE, a seguinte em andamento e as outras travadas', () => {
    expect([1, 2, 3].map((n) => stepState(n, 1))).toEqual(['DONE', 'IN_PROGRESS', 'LOCKED']);
    expect([1, 2, 3].map((n) => stepState(n, 0))).toEqual(['IN_PROGRESS', 'LOCKED', 'LOCKED']);
  });
});
