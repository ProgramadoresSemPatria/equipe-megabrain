import { describe, expect, it } from 'vitest';
import { isPipelineView, pipelineFromGithub, pipelineOf, type PipelineSubmission } from './pipeline';
import type { WorkflowRun } from './submission';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 12, 14, minute));
const sub = (data: Partial<PipelineSubmission> & { status: string }): PipelineSubmission => ({ step: 1, createdAt: at(0), workflowRunId: null, testResults: null, ...data });
const tests = (...passed: boolean[]) => passed.map((p, i) => ({ name: `t${i}`, passed: p }));

describe('pipelineOf', () => {
  it('sem envio para o SHA não há pipeline conhecido', () => {
    expect(pipelineOf([])).toBeNull();
  });

  it('envio aguardando sem run conhecido é PENDING; com run em execução é RUNNING', () => {
    expect(pipelineOf([sub({ status: 'PENDING_PIPELINE' })])).toEqual({ status: 'PENDING', steps: [] });
    expect(pipelineOf([sub({ status: 'PENDING_PIPELINE', workflowRunId: 99n })])).toEqual({ status: 'RUNNING', steps: [] });
  });

  it('envio sem run depois da espera é NOT_FOUND', () => {
    expect(pipelineOf([sub({ status: 'PIPELINE_NOT_FOUND' })])).toEqual({ status: 'NOT_FOUND', steps: [] });
  });

  it('envio recusado por arquivos não leu o pipeline', () => {
    expect(pipelineOf([sub({ status: 'REJECTED_FILES' })])).toBeNull();
  });

  it('resultado lido vira COMPLETED com os testes de cada etapa, valendo o envio mais recente da etapa', () => {
    const view = pipelineOf([
      sub({ status: 'REJECTED_TESTS', step: 2, createdAt: at(3), testResults: tests(true, false, false) }),
      sub({ status: 'REJECTED_TESTS', step: 1, createdAt: at(1), testResults: tests(false, false) }),
      sub({ status: 'ACCEPTED', step: 1, createdAt: at(2), testResults: tests(true, true) }),
    ]);
    expect(view?.status).toBe('COMPLETED');
    expect(view?.steps.map(({ step, passed, total }) => [step, passed, total])).toEqual([[1, 2, 2], [2, 1, 3]]);
  });

  it('envio com run recusado (REJECTED_RUN, IGNORED_LATE) não vira COMPLETED com testes reprovados', () => {
    const rejected = sub({ status: 'REJECTED_TESTS', testResults: tests(false, false), runRejection: 'WRONG_WORKFLOW' });
    expect(pipelineOf([rejected])).toEqual({ status: 'NOT_FOUND', steps: [] });
    expect(pipelineOf([sub({ ...rejected, runRejection: 'IGNORED_LATE' })])).toEqual({ status: 'NOT_FOUND', steps: [] });
  });

  it('run recusado não apaga o resultado real de outra etapa do mesmo SHA', () => {
    const view = pipelineOf([sub({ status: 'ACCEPTED', step: 1, testResults: tests(true, true) }), sub({ status: 'REJECTED_TESTS', step: 2, createdAt: at(2), testResults: tests(false), runRejection: 'SELF_HOSTED' })]);
    expect(view?.steps.map((s) => s.step)).toEqual([1]);
  });
});

describe('pipelineFromGithub', () => {
  const SHA = 'a'.repeat(40);
  const steps = [{ number: 1, tests: ['t0', 't1'] }, { number: 2, tests: ['u0'] }];
  const run = (over: Partial<WorkflowRun> = {}): WorkflowRun => ({ path: '.github/workflows/grade.yml', event: 'push', headSha: SHA, status: 'completed', conclusion: 'success', createdAt: at(0), hostedRunner: true, ...over });
  const results = (over: { sha?: string; steps?: { step: number; tests: { name: string; passed: boolean }[] }[] } = {}) => ({
    sha: SHA,
    steps: [{ step: 1, tests: [{ name: 't0', passed: true }, { name: 't1', passed: false }] }, { step: 2, tests: [{ name: 'u0', passed: true }] }],
    ...over,
  });
  const view = (r: WorkflowRun | null, res: ReturnType<typeof results> | null = null) => pipelineFromGithub({ sha: SHA, run: r, results: res, steps });
  const NOT_FOUND = { status: 'NOT_FOUND', steps: [] };

  it('run na fila é PENDING e em execução é RUNNING', () => {
    expect(view(run({ status: 'queued', conclusion: null }))).toEqual({ status: 'PENDING', steps: [] });
    expect(view(run({ status: 'in_progress', conclusion: null }))).toEqual({ status: 'RUNNING', steps: [] });
  });

  it('run concluído com o artefato do SHA vira COMPLETED com os testes de todas as etapas, inclusive a reprovada', () => {
    const done = view(run({ conclusion: 'failure' }), results());
    expect(done.status).toBe('COMPLETED');
    expect(done.steps.map(({ step, passed, total }) => [step, passed, total])).toEqual([[1, 1, 2], [2, 1, 1]]);
  });

  it('sem run, ou run que não é o grade.yml oficial deste SHA, é NOT_FOUND', () => {
    expect(view(null)).toEqual(NOT_FOUND);
    for (const bad of [{ path: '.github/workflows/outro.yml' }, { headSha: 'b'.repeat(40) }, { event: 'workflow_dispatch' }, { hostedRunner: false }]) {
      expect(view(run(bad), results())).toEqual(NOT_FOUND);
    }
  });

  it('run cancelado, sem artefato, de outro SHA ou com testes diferentes dos da etapa é NOT_FOUND', () => {
    expect(view(run({ conclusion: 'cancelled' }), results())).toEqual(NOT_FOUND);
    expect(view(run(), null)).toEqual(NOT_FOUND);
    expect(view(run(), results({ sha: 'b'.repeat(40) }))).toEqual(NOT_FOUND);
    expect(view(run(), results({ steps: [{ step: 1, tests: [{ name: 't0', passed: true }, { name: 'inventado', passed: true }] }, { step: 2, tests: [{ name: 'u0', passed: true }] }] }))).toEqual(NOT_FOUND);
    expect(view(run(), results({ steps: [{ step: 1, tests: [{ name: 't0', passed: true }, { name: 't1', passed: true }] }] }))).toEqual(NOT_FOUND);
  });

  it('isPipelineView recusa o que não tem o formato gravado', () => {
    expect(isPipelineView({ status: 'RUNNING', steps: [] })).toBe(true);
    expect(isPipelineView({ status: 'COMPLETED', steps: [{ step: 1, passed: 1, total: 1, tests: [{ name: 'a', passed: true }] }] })).toBe(true);
    for (const bad of [null, 'RUNNING', { status: 'DONE', steps: [] }, { status: 'RUNNING' }, { status: 'COMPLETED', steps: [{ step: 1 }] }]) expect(isPipelineView(bad)).toBe(false);
  });
});
