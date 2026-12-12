import type { StoredTest } from './step-submission';
import type { ResultsFile } from '../../github/domain/results';
import { GRADE_WORKFLOW_PATH, type WorkflowRun } from './submission';

export interface PipelineSubmission {
  step: number;
  status: string;
  createdAt: Date;
  workflowRunId: bigint | null;
  testResults: unknown;
  /** REJECTED_RUN/IGNORED_LATE: o run não provou nenhum teste, mesmo com `testResults` trazendo tudo reprovado. */
  runRejection?: string | null;
}

export interface PipelineView {
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'NOT_FOUND';
  steps: { step: number; passed: number; total: number; tests: StoredTest[] }[];
}

/**
 * `lastPush.pipeline` (só informativo): o que o `grade.yml` do SHA do último push mostrou, derivado dos envios de etapa
 * feitos com esse SHA (cujo resultado já veio da API do GitHub, CHAL-12). Sem envio para o SHA, ou com o envio
 * recusado por arquivos (o pipeline nem chegou a ser lido), não há o que mostrar.
 */
export function pipelineOf(submissions: readonly PipelineSubmission[]): PipelineView | null {
  const ordered = [...submissions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const latestByStep = new Map<number, PipelineSubmission>();
  for (const submission of ordered) {
    // Run recusado (outro workflow, runner próprio, sem artefato, fora do prazo) não mostrou teste nenhum: não vira "testes reprovados".
    if (submission.testResults && !submission.runRejection) latestByStep.set(submission.step, submission);
  }
  const steps = [...latestByStep.values()]
    .sort((a, b) => a.step - b.step)
    .map(({ step, testResults }) => {
      const tests = testResults as StoredTest[];
      return { step, passed: tests.filter((t) => t.passed).length, total: tests.length, tests };
    });
  if (steps.length) return { status: 'COMPLETED', steps };

  const last = ordered.at(-1);
  if (ordered.some((s) => s.runRejection)) return { status: 'NOT_FOUND', steps: [] };
  if (last?.status === 'PENDING_PIPELINE') return { status: last.workflowRunId === null ? 'PENDING' : 'RUNNING', steps: [] };
  if (last?.status === 'PIPELINE_NOT_FOUND') return { status: 'NOT_FOUND', steps: [] };
  return null;
}

export interface ExpectedStep {
  number: number;
  tests: readonly string[];
}

/**
 * `lastPush.pipeline` lido direto da API do GitHub no `workflow_run` (design.md, módulo `webhooks`): só informativo,
 * nunca decide etapa (CHAL-12). Tudo vem do run e do artefato lidos com o token do dono do repositório; o payload
 * do webhook só avisa que vale olhar. Run que não seja o `grade.yml` oficial deste SHA, em runner hospedado, concluído
 * com `success`/`failure`, ou artefato do SHA errado ou com testes diferentes dos da etapa, vale como `NOT_FOUND`:
 * não há resultado confiável para mostrar (e nenhuma nota muda por isso).
 */
export function pipelineFromGithub(input: { sha: string; run: WorkflowRun | null; results: ResultsFile | null; steps: readonly ExpectedStep[] }): PipelineView {
  const { sha, run, results, steps } = input;
  const notFound: PipelineView = { status: 'NOT_FOUND', steps: [] };
  if (!run || run.path !== GRADE_WORKFLOW_PATH || run.headSha !== sha || run.event !== 'push' || !run.hostedRunner) return notFound;
  if (run.status === 'queued') return { status: 'PENDING', steps: [] };
  if (run.status === 'in_progress') return { status: 'RUNNING', steps: [] };
  if (run.conclusion !== 'success' && run.conclusion !== 'failure') return notFound;
  if (!results || results.sha !== sha) return notFound;

  const view: PipelineView['steps'] = [];
  for (const expected of steps) {
    const found = results.steps.filter((s) => s.step === expected.number);
    const tests = found.length === 1 ? found[0]!.tests : null;
    const names = new Set(tests?.map((t) => t.name));
    if (!tests || names.size !== tests.length || names.size !== expected.tests.length || !expected.tests.every((name) => names.has(name))) return notFound;
    view.push({ step: expected.number, passed: tests.filter((t) => t.passed).length, total: tests.length, tests });
  }
  return { status: 'COMPLETED', steps: view };
}

const isTest = (t: unknown): t is StoredTest => typeof t === 'object' && t !== null && typeof (t as StoredTest).name === 'string' && typeof (t as StoredTest).passed === 'boolean';

/** Formato do `Push.pipeline` gravado (JSON sem tipo no banco); inválido vale como ausente e cai na derivação. */
export function isPipelineView(value: unknown): value is PipelineView {
  const v = value as PipelineView | null;
  return (
    typeof v === 'object' && v !== null && ['PENDING', 'RUNNING', 'COMPLETED', 'NOT_FOUND'].includes(v.status) && Array.isArray(v.steps) &&
    v.steps.every((s) => Number.isInteger(s?.step) && Number.isInteger(s.passed) && Number.isInteger(s.total) && Array.isArray(s.tests) && s.tests.every(isTest))
  );
}
