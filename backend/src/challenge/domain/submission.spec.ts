import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timing } from '../../config/domain/timing';
import {
  GRADE_WORKFLOW_PATH,
  judgeSubmission,
  type SubmissionInput,
  type WorkflowRun,
} from './submission';

const referenceCases: { allowed: string; path: string; matches: boolean }[] = JSON.parse(
  readFileSync(
    join(__dirname, '../../../../ai/contracts/allowed-paths.cases.json'),
    'utf-8',
  ),
).cases;

const SHA = 'a'.repeat(40);
const deadline = new Date('2026-06-01T13:00:00Z');
const before = new Date('2026-06-01T12:30:00Z');

const run: WorkflowRun = {
  path: GRADE_WORKFLOW_PATH,
  event: 'push',
  headSha: SHA,
  status: 'completed',
  conclusion: 'success',
  createdAt: before,
  hostedRunner: true,
};

const base: SubmissionInput = {
  sha: SHA,
  changedFiles: ['src/step1.ts', 'src/util/a.ts'],
  allowedFiles: ['src/step1.ts', 'src/util/'],
  expectedTests: ['t1', 't2'],
  run,
  results: { sha: SHA, tests: [{ name: 't2', passed: true }, { name: 't1', passed: true }] },
  pushReceivedAt: before,
  now: before,
  pipelineTimeoutMs: timing(false).pipelineTimeoutMs,
  deadline,
};

const judge = (patch: Partial<SubmissionInput>) => judgeSubmission({ ...base, ...patch });

describe('judgeSubmission', () => {
  it('CHAL-21 sem webhook, usa a criação do run validado, não a hora da consulta', () => {
    const now = new Date(deadline.getTime() + 1);
    const missingWebhook = { pushReceivedAt: null, now };
    expect(judge({ ...missingWebhook, run: { ...run, createdAt: deadline } }).status).toBe('ACCEPTED');
    expect(judge({ ...missingWebhook, run: { ...run, createdAt: now } }).status).toBe('IGNORED_LATE');
    expect(judge({ ...missingWebhook, run: { ...run, headSha: 'b'.repeat(40), createdAt: now } }))
      .toEqual({ status: 'REJECTED_RUN', reason: 'WRONG_SHA' });
    expect(judge({ ...missingWebhook, run: null }).status).toBe('PENDING_PIPELINE');
  });

  it('CHAL-12 um run tardio de outro workflow não torna o push atrasado', () => {
    expect(judge({ run: { ...run, path: '.github/workflows/docs.yml', createdAt: new Date(deadline.getTime() + 1) } }))
      .toEqual({ status: 'REJECTED_RUN', reason: 'WRONG_WORKFLOW' });
  });

  it('CHAL-14 aceita diff permitido com 100% dos testes aprovados', () => {
    expect(judge({})).toEqual({ status: 'ACCEPTED' });
  });

  it('CHAL-14 exige exatamente os testes da etapa, sem omissões, substituições ou duplicatas', () => {
    for (const names of [['t1'], ['t1', 'outro'], ['t1', 't1'], ['t1', 't2', 'extra']]) {
      expect(judge({ results: { sha: SHA, tests: names.map((name) => ({ name, passed: true })) } }))
        .toEqual({ status: 'REJECTED_RUN', reason: 'TEST_SET_MISMATCH' });
    }
    expect(judge({ expectedTests: [], results: { sha: SHA, tests: [] } }).status).toBe('REJECTED_RUN');
  });

  it('CHAL-10 recusa arquivo fora da lista e lista os proibidos', () => {
    expect(judge({ changedFiles: ['src/step1.ts', '.github/workflows/grade.yml', 'test/a.ts'] })).toEqual({
      status: 'REJECTED_FILES',
      forbiddenFiles: ['.github/workflows/grade.yml', 'test/a.ts'],
    });
  });

  it('CHAL-10 pasta permitida não libera um prefixo parecido', () => {
    expect(judge({ changedFiles: ['src/utilities/x.ts'] }).status).toBe('REJECTED_FILES');
  });

  it('CHAL-10 aplica o padrão do contrato só aos testes permitidos', () => {
    const allowedFiles = ['tests/test_mine_*.py'];
    const changedFiles = ['tests/test_mine_busca.py'];
    expect(judge({ allowedFiles, changedFiles }).status).toBe('ACCEPTED');
    const forbiddenFiles = ['tests/test_step2_citations.py', 'tests/test_mine_dir/outro.py'];
    expect(judge({ allowedFiles, changedFiles: [...changedFiles, ...forbiddenFiles] }))
      .toEqual({ status: 'REJECTED_FILES', forbiddenFiles });
  });

  // Os mesmos casos que o `ai` confere no corte por tokens (#91); o `matches` veio do Node.
  it.each(referenceCases)('CHAL-10 caso de referência: $allowed ~ $path → $matches', (c) => {
    const status = judge({ allowedFiles: [c.allowed], changedFiles: [c.path] }).status;
    expect(status).toBe(c.matches ? 'ACCEPTED' : 'REJECTED_FILES');
  });

  it('CHAL-13 recusa se algum teste falhou e lista os nomes', () => {
    const results = {
      sha: SHA,
      tests: [
        { name: 't1', passed: true },
        { name: 't2', passed: false },
      ],
    };
    expect(judge({ results, run: { ...run, conclusion: 'failure' } })).toEqual({
      status: 'REJECTED_TESTS',
      failedTests: ['t2'],
    });
  });

  it('CHAL-24 aguarda dez minutos a partir do push antes de declarar o run ausente', () => {
    const withoutRun = (elapsed: number) =>
      judge({ run: null, results: null, now: new Date(before.getTime() + elapsed) }).status;
    expect(withoutRun(599_999)).toBe('PENDING_PIPELINE');
    expect(withoutRun(600_000)).toBe('PIPELINE_NOT_FOUND');
    expect(withoutRun(600_001)).toBe('PIPELINE_NOT_FOUND');
  });

  it('CHAL-12 recusa run de outro workflow', () => {
    expect(judge({ run: { ...run, path: '.github/workflows/fake.yml' } })).toEqual({
      status: 'REJECTED_RUN',
      reason: 'WRONG_WORKFLOW',
    });
  });

  it('CHAL-12 recusa run de outro SHA', () => {
    expect(judge({ run: { ...run, headSha: 'b'.repeat(40) } })).toEqual({
      status: 'REJECTED_RUN',
      reason: 'WRONG_SHA',
    });
  });

  it('CHAL-12 recusa run de evento manual', () => {
    expect(judge({ run: { ...run, event: 'workflow_dispatch' } })).toEqual({
      status: 'REJECTED_RUN',
      reason: 'WRONG_EVENT',
    });
  });

  it('CHAL-12 recusa run em runner próprio', () => {
    expect(judge({ run: { ...run, hostedRunner: false } })).toEqual({
      status: 'REJECTED_RUN',
      reason: 'SELF_HOSTED',
    });
  });

  it('CHAL-12 recusa artefato ausente ou de outro SHA', () => {
    expect(judge({ results: null })).toEqual({ status: 'REJECTED_RUN', reason: 'MISSING_RESULTS' });
    expect(judge({ results: { sha: 'b'.repeat(40), tests: [{ name: 't', passed: true }] } })).toEqual({
      status: 'REJECTED_RUN',
      reason: 'RESULTS_SHA_MISMATCH',
    });
  });

  it('CHAL-11 pipeline ainda rodando fica pendente', () => {
    expect(judge({ run: { ...run, status: 'in_progress', conclusion: null }, results: null })).toEqual({
      status: 'PENDING_PIPELINE',
    });
  });

  it('CHAL-16 ignora push recebido depois do prazo ou run criado depois dele', () => {
    expect(judge({ pushReceivedAt: new Date('2026-06-01T13:00:01Z') })).toEqual({
      status: 'IGNORED_LATE',
    });
    expect(judge({ run: { ...run, createdAt: new Date('2026-06-01T13:00:01Z') } })).toEqual({
      status: 'IGNORED_LATE',
    });
  });

  it('CHAL-16 push exatamente no prazo ainda vale', () => {
    expect(judge({ pushReceivedAt: deadline, run: { ...run, createdAt: deadline } }).status).toBe(
      'ACCEPTED',
    );
  });

  it('CHAL-25 aceita o resultado de pipeline que termina depois do prazo', () => {
    // O prazo só olha o push e o created_at do run, não quando o run terminou.
    expect(judge({ pushReceivedAt: new Date('2026-06-01T12:59:59Z') }).status).toBe('ACCEPTED');
  });
});
