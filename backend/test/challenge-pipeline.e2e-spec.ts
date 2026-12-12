import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EvaluateStepJob } from '../src/challenge/evaluate-step.job';
import { RecordPipelineJob } from '../src/challenge/record-pipeline.job';
import { createApp } from '../src/create-app';
import { timing } from '../src/config/domain/timing';
import { encryptToken } from '../src/github/token-crypto';
import { loadChallengeContent } from '../src/review/challenge-content';
import { encryptedGhToken, mockEvaluation, tokenKey } from './support/github-mocks';
import { resetDb, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 30_000 });

const BASE = 'c'.repeat(40);
const SHA = '1'.repeat(40);
const SECRET = 'segredo-do-repo';
const REPO = 'ana/skillproof-ai-engineer-7f3a';
const stepTests = loadChallengeContent('AI_ENGINEER').steps[0]!.tests.map((name) => ({ name, passed: true }));
const PIPELINE_TIMEOUT_MS = timing(process.env.DEMO_MODE === 'true').pipelineTimeoutMs;
const minutes = (m: number) => m * 60_000;

describe('T40 pipeline em andamento e não encontrado', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let attemptId: string;
  let runId: string;
  let evaluator: EvaluateStepJob;
  let recorder: RecordPipelineJob;

  beforeAll(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    app = await createApp();
    await app.init();
    evaluator = app.get(EvaluateStepJob);
    recorder = app.get(RecordPipelineJob);
  });

  beforeEach(async () => {
    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    const userId = signup.body.user.id;
    await prisma.githubAccount.create({ data: { userId, githubId: 1n, login: 'ana', tokenEncrypted: encryptedGhToken() } });
    attemptId = (await prisma.attempt.create({ data: { userId, track: 'AI_ENGINEER', status: 'CHALLENGE', theoryScore: 87, theoryTries: 1, challengeTries: 1 } })).id;
    runId = (
      await prisma.challengeRun.create({
        data: {
          attemptId,
          tryNumber: 1,
          seed: '7f3a-91b2',
          variant: 'a',
          repoOwner: 'ana',
          repoName: 'skillproof-ai-engineer-7f3a',
          baseSha: BASE,
          provisionStatus: 'READY',
          webhookId: 1n,
          webhookSecretEnc: encryptToken(SECRET, tokenKey()),
          deadlineAt: new Date(Date.now() + 3_000_000),
        },
      })
    ).id;
  });

  afterEach(() => nock.cleanAll());

  afterAll(async () => {
    nock.enableNetConnect();
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const green = { run: { status: 'completed', conclusion: 'success', createdAt: new Date().toISOString() }, results: { sha: SHA, steps: [{ step: 1, tests: stepTests }] } };
  const submission = (status: 'PENDING_PIPELINE' | 'PIPELINE_NOT_FOUND', createdAt = new Date()) => prisma.stepSubmission.create({ data: { challengeRunId: runId, step: 1, sha: SHA, status, createdAt } });
  const reload = (id: string) => prisma.stepSubmission.findUniqueOrThrow({ where: { id } });
  function webhook(event: string, payload: object) {
    const body = JSON.stringify({ repository: { full_name: REPO, default_branch: 'main' }, ...payload });
    return request(app.getHttpServer())
      .post('/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', event)
      .set('X-GitHub-Delivery', 'd-1')
      .set('X-Hub-Signature-256', `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`)
      .send(body);
  }
  const workflowRun = (action: string, sha = SHA) => webhook('workflow_run', { action, workflow_run: { head_sha: sha, status: action === 'completed' ? 'completed' : 'in_progress', conclusion: 'success' } });

  it('CHAL-11 run ainda rodando: o envio fica aguardando o pipeline, sem decidir', async () => {
    const pending = await submission('PENDING_PIPELINE');
    mockEvaluation(BASE, SHA, { run: { status: 'in_progress', conclusion: null, createdAt: new Date().toISOString() } });

    await evaluator.evaluate(pending.id);

    expect(await reload(pending.id)).toMatchObject({ status: 'PENDING_PIPELINE', decidedAt: null });
  });

  it('CHAL-11 workflow_run concluído reavalia o envio em espera e a etapa avança pelo resultado do GitHub', async () => {
    const pending = await submission('PENDING_PIPELINE');
    mockEvaluation(BASE, SHA, green);

    const res = await workflowRun('completed');
    const done = await waitFor(async () => (await reload(pending.id)).status !== 'PENDING_PIPELINE' && (await reload(pending.id)));

    expect(res.status).toBe(202);
    expect(done.status).toBe('ACCEPTED');
    expect(await prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ stepsDone: 1, currentStep: 2 });
  });

  it('CHAL-11 o workflow_run só avisa: o conteúdo dele nunca decide a etapa', async () => {
    const pending = await submission('PENDING_PIPELINE');
    // O GitHub (compare) diz que o candidato mexeu num arquivo protegido; o payload do webhook jura que deu tudo certo.
    mockEvaluation(BASE, SHA, { files: ['grader/tests/step1/test_a.py'] });

    await webhook('workflow_run', { action: 'completed', score: 100, workflow_run: { head_sha: SHA, conclusion: 'success', status: 'completed' } });
    const done = await waitFor(async () => (await reload(pending.id)).status !== 'PENDING_PIPELINE' && (await reload(pending.id)));

    expect(done.status).toBe('REJECTED_FILES');
  });

  it('CHAL-11 workflow_run que não terminou, de outro SHA ou sem envio em espera não chama o GitHub', async () => {
    const pending = await submission('PENDING_PIPELINE');

    expect((await workflowRun('in_progress')).status).toBe(202);
    expect((await workflowRun('completed', '2'.repeat(40))).status).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 2_500));

    // Qualquer chamada ao GitHub sem mock falharia ("No match") e o job deixaria alerta.
    expect(await reload(pending.id)).toMatchObject({ status: 'PENDING_PIPELINE' });
    expect(await prisma.adminAlert.count()).toBe(0);
  });

  it('CHAL-24 sem nenhum run 10 min depois do push, o envio vira "Pipeline não encontrado" e a etapa segue em andamento', async () => {
    const pushAt = new Date(Date.now() - PIPELINE_TIMEOUT_MS - minutes(1));
    await prisma.push.create({ data: { challengeRunId: runId, sha: SHA, receivedAt: pushAt, afterDeadline: false } });
    const pending = await submission('PENDING_PIPELINE');
    mockEvaluation(BASE, SHA, { run: null });

    await evaluator.evaluate(pending.id);

    expect(await reload(pending.id)).toMatchObject({ status: 'PIPELINE_NOT_FOUND' });
    expect(await prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ stepsDone: 0, currentStep: 1 });
  });

  it('CHAL-24 antes dos 10 min o envio continua aguardando', async () => {
    await prisma.push.create({ data: { challengeRunId: runId, sha: SHA, receivedAt: new Date(Date.now() - PIPELINE_TIMEOUT_MS + minutes(2)), afterDeadline: false } });
    const pending = await submission('PENDING_PIPELINE');
    mockEvaluation(BASE, SHA, { run: null });

    await evaluator.evaluate(pending.id);

    expect(await reload(pending.id)).toMatchObject({ status: 'PENDING_PIPELINE' });
  });

  it('CHAL-24 o run que aparece depois do "não encontrado" ainda decide o envio', async () => {
    const lost = await submission('PIPELINE_NOT_FOUND');
    mockEvaluation(BASE, SHA, green);

    const res = await workflowRun('completed');
    const done = await waitFor(async () => (await reload(lost.id)).status !== 'PIPELINE_NOT_FOUND' && (await reload(lost.id)));

    expect(res.status).toBe(202);
    expect(done.status).toBe('ACCEPTED');
  });

  it('CHAL-24 o envio agenda a verificação do pipeline para 10 min depois do push', async () => {
    const pushAt = new Date(Date.now() - minutes(3));
    await prisma.push.create({ data: { challengeRunId: runId, sha: SHA, receivedAt: pushAt, afterDeadline: false } });
    mockEvaluation(BASE, SHA, { files: ['Dockerfile.app'] });

    const res = await request(app.getHttpServer()).post('/v1/attempts/current/challenge/steps/1/submit').set('Cookie', cookie).send({});

    const [job] = await prisma.$queryRaw<{ start_after: Date }[]>`select start_after from pgboss.job where name = 'challenge.pipeline-timeout' and data->>'submissionId' = ${res.body.id}`;
    expect(Math.abs(job!.start_after.getTime() - (pushAt.getTime() + PIPELINE_TIMEOUT_MS))).toBeLessThan(2_000);
  });

  describe('lastPush.pipeline gravado pelo workflow_run', () => {
    const allSteps = loadChallengeContent('AI_ENGINEER').steps.map((step) => ({ step: step.number, tests: step.tests.map((name) => ({ name, passed: true })) }));
    const full = { run: { status: 'completed', conclusion: 'success', createdAt: new Date().toISOString() }, results: { sha: SHA, steps: allSteps } };
    const addPush = (sha = SHA) => prisma.push.create({ data: { challengeRunId: runId, sha, afterDeadline: false } });
    const stored = () => prisma.push.findFirstOrThrow({ where: { challengeRunId: runId, sha: SHA } });
    const lastPush = async () => (await request(app.getHttpServer()).get('/v1/attempts/current/challenge').set('Cookie', cookie)).body.lastPush;
    const record = async (mock: Parameters<typeof mockEvaluation>[2]) => {
      mockEvaluation(BASE, SHA, mock);
      await recorder.record(runId, SHA);
    };

    it('o painel aparece com o push, antes de qualquer envio de etapa: em execução e depois concluído com os testes', async () => {
      await addPush();
      expect((await lastPush()).pipeline).toBeNull();

      await record({ run: { status: 'in_progress', conclusion: null, createdAt: new Date().toISOString() } });
      expect((await lastPush()).pipeline).toEqual({ status: 'RUNNING', steps: [] });

      await record(full);
      const { pipeline } = await lastPush();
      expect(pipeline.status).toBe('COMPLETED');
      expect(pipeline.steps).toHaveLength(allSteps.length);
      expect(pipeline.steps[0]).toMatchObject({ step: 1, passed: allSteps[0]!.tests.length, total: allSteps[0]!.tests.length });
      // Só informa: nenhuma etapa foi decidida, nenhum envio criado.
      expect(await prisma.stepSubmission.count()).toBe(0);
      expect(await prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ stepsDone: 0, currentStep: 1 });
    });

    it('o webhook enfileira a gravação e o payload nunca vira dado: o que vale é a API do GitHub', async () => {
      await addPush();
      mockEvaluation(BASE, SHA, { run: { status: 'in_progress', conclusion: null, createdAt: new Date().toISOString() } });

      // O payload jura que terminou com 100 pontos; o GitHub diz que ainda roda.
      const res = await webhook('workflow_run', { action: 'in_progress', score: 100, pipeline: { status: 'COMPLETED', steps: [] }, workflow_run: { head_sha: SHA, conclusion: 'success', status: 'completed' } });
      const saved = await waitFor(async () => {
        const push = await stored();
        return push.pipeline ? push : null;
      });

      expect(res.status).toBe(202);
      expect(saved.pipeline).toEqual({ status: 'RUNNING', steps: [] });
    });

    it('webhook repetido grava o mesmo resultado, sem criar registros novos', async () => {
      await addPush();
      await record(full);
      const first = await stored();
      await record(full);

      const again = await stored();
      expect(again.pipeline).toEqual(first.pipeline);
      expect(await prisma.push.count({ where: { challengeRunId: runId } })).toBe(1);
    });

    it('leitura mais antiga que chega depois não sobrescreve a mais nova', async () => {
      await addPush();
      await record(full);
      const completed = await stored();
      // Simula um job lento: já leu o GitHub antes da leitura gravada, quando o run ainda rodava.
      await prisma.push.update({ where: { id: completed.id }, data: { pipelineCheckedAt: new Date(Date.now() + 60_000) } });

      await record({ run: { status: 'in_progress', conclusion: null, createdAt: new Date().toISOString() } });

      expect((await stored()).pipeline).toEqual(completed.pipeline);
    });

    it('run que não é o grade.yml oficial vira NOT_FOUND, não COMPLETED com testes reprovados, e a nota não muda', async () => {
      await addPush();

      await record({ ...full, run: { ...full.run, path: '.github/workflows/falso.yml' } });

      expect((await lastPush()).pipeline).toEqual({ status: 'NOT_FOUND', steps: [] });
      expect(await prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ stepsDone: 0, currentStep: 1 });
    });

    it('artefato com testes inventados ou de outro SHA vira NOT_FOUND', async () => {
      await addPush();

      await record({ ...full, results: { sha: SHA, steps: [{ step: 1, tests: [{ name: 'inventado', passed: true }] }] } });
      expect((await stored()).pipeline).toEqual({ status: 'NOT_FOUND', steps: [] });

      await record({ ...full, results: { ...full.results, sha: '9'.repeat(40) } });
      expect((await stored()).pipeline).toEqual({ status: 'NOT_FOUND', steps: [] });
    });

    it('falha do GitHub não apaga o dado anterior nem pausa a tentativa', async () => {
      await addPush();
      await record(full);
      const before = (await stored()).pipeline;
      nock('https://api.github.com').get(/grade\.yml\/runs/).query(true).reply(500, { message: 'boom' });

      await recorder.record(runId, SHA);

      expect((await stored()).pipeline).toEqual(before);
      expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe('CHALLENGE');
    });

    it('envio com run recusado não mostra testes reprovados no pipeline derivado', async () => {
      await addPush();
      await prisma.stepSubmission.create({ data: { challengeRunId: runId, step: 1, sha: SHA, status: 'REJECTED_TESTS', testResults: [{ name: 'a', passed: false }], runRejection: 'WRONG_WORKFLOW', decidedAt: new Date() } });

      expect((await lastPush()).pipeline).toEqual({ status: 'NOT_FOUND', steps: [] });
    });
  });
});
