import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EvaluateStepJob } from '../src/challenge/evaluate-step.job';
import { createApp } from '../src/create-app';
import { GithubService } from '../src/github/github.service';
import { loadChallengeContent } from '../src/review/challenge-content';
import { encryptedGhToken, mockEvaluation } from './support/github-mocks';
import { resetDb, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 30_000 });

const BASE = 'c'.repeat(40);
const ROOT = '/repos/ana/skillproof-ai-engineer-7f3a';
const SHA_1 = '1'.repeat(40);
const SHA_2 = '2'.repeat(40);
const SHA_LATE = '9'.repeat(40);
const steps = loadChallengeContent('AI_ENGINEER').steps;
const tests = (step: number, passed = true) => steps[step - 1]!.tests.map((name) => ({ name, passed }));
const results = (sha: string, step: number, passed = true) => ({ sha, steps: [{ step, tests: tests(step, passed) }] });
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

describe('T39 enviar etapa', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let userId: string;
  let attemptId: string;
  let runId: string;
  let evaluator: EvaluateStepJob;

  beforeAll(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    app = await createApp();
    await app.init();
    evaluator = app.get(EvaluateStepJob);
  });

  beforeEach(async () => {
    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    userId = signup.body.user.id;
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
          repoUrl: 'https://github.com/ana/skillproof-ai-engineer-7f3a',
          baseSha: BASE,
          provisionStatus: 'READY',
          deadlineAt: new Date(Date.now() + 3_000_000),
        },
      })
    ).id;
  });

  afterEach(() => {
    nock.cleanAll();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    nock.enableNetConnect();
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const submit = (n: number, body: object = {}) => request(app.getHttpServer()).post(`/v1/attempts/current/challenge/steps/${n}/submit`).set('Cookie', cookie).send(body);
  const pushed = (sha: string, receivedAt: Date, afterDeadline = false) => prisma.push.create({ data: { challengeRunId: runId, sha, receivedAt, afterDeadline } });
  const pending = (step: number, sha: string, createdAt = new Date()) => prisma.stepSubmission.create({ data: { challengeRunId: runId, step, sha, status: 'PENDING_PIPELINE', createdAt } });
  const submissionOf = (id: string) => prisma.stepSubmission.findUniqueOrThrow({ where: { id } });
  const decided = (id: string) => waitFor(async () => (await prisma.stepSubmission.findUnique({ where: { id } }).then((s) => (s && s.status !== 'PENDING_PIPELINE' ? s : null))) ?? false);
  const evaluate = async (step: number, sha: string) => {
    const s = await pending(step, sha);
    await evaluator.evaluate(s.id);
    return submissionOf(s.id);
  };
  const run = () => prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } });
  const green = (sha: string, step = 1) => ({ run: { status: 'completed', conclusion: 'success', createdAt: new Date().toISOString() }, results: results(sha, step) });

  it('CHAL-09 avalia o último push registrado dentro do prazo e ignora o de fora do prazo', async () => {
    await pushed(SHA_1, minutesAgo(20));
    await pushed(SHA_2, minutesAgo(10));
    await pushed(SHA_LATE, minutesAgo(1), true);
    mockEvaluation(BASE, SHA_2, { files: ['grader/tests/step1.py'] });

    const res = await submit(1);

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ step: 1, sha: SHA_2, status: 'PENDING_PIPELINE', decidedAt: null, forbiddenFiles: [], tests: [], passedCount: null });
    await decided(res.body.id);
  });

  it('CHAL-12 o corpo do envio não decide nada: nota e resultado enviados pelo candidato são ignorados', async () => {
    await pushed(SHA_1, minutesAgo(5));
    mockEvaluation(BASE, SHA_1, { files: ['src/retriever.py'], run: { status: 'in_progress', conclusion: null, createdAt: new Date().toISOString() } });

    const res = await submit(1, { status: 'ACCEPTED', tests: tests(1), score: 100, sha: SHA_2 });
    await waitFor(async () => nock.isDone());

    expect(res.body).toMatchObject({ sha: SHA_1, status: 'PENDING_PIPELINE', tests: [] });
    expect((await run()).stepsDone).toBe(0);
  });

  it('CHAL-10 arquivo fora da lista da etapa recusa o envio, lista os arquivos e mantém a etapa em andamento', async () => {
    mockEvaluation(BASE, SHA_1, { files: ['src/retriever.py', 'grader/tests/step1/test_a.py', '.github/workflows/grade.yml'] });

    const done = await evaluate(1, SHA_1);

    expect(done).toMatchObject({ status: 'REJECTED_FILES', forbiddenFiles: ['grader/tests/step1/test_a.py', '.github/workflows/grade.yml'] });
    expect(await run()).toMatchObject({ stepsDone: 0, currentStep: 1 });
  });

  it('CHAL-10 a etapa 1 não pode tocar os arquivos da etapa 2, e a etapa 2 pode tocar os da etapa 1', async () => {
    const step2Only = steps[1]!.allowedFiles.find((f) => !steps[0]!.allowedFiles.includes(f))!;
    const step1File = steps[0]!.allowedFiles.find((f) => !f.includes('*'))!;
    mockEvaluation(BASE, SHA_1, { files: [step2Only] });
    expect((await evaluate(1, SHA_1)).status).toBe('REJECTED_FILES');
    // A recusa por arquivo nem consulta o run: descarta os mocks que sobraram para não vazarem para a etapa 2.
    nock.cleanAll();

    await prisma.challengeRun.update({ where: { id: runId }, data: { stepsDone: 1, currentStep: 2 } });
    mockEvaluation(BASE, SHA_2, { files: [step1File, step2Only], ...green(SHA_2, 2) });
    expect((await evaluate(2, SHA_2)).status).toBe('ACCEPTED');
  });

  it('CHAL-11 pipeline ainda rodando deixa a etapa aguardando', async () => {
    mockEvaluation(BASE, SHA_1, { run: { status: 'in_progress', conclusion: null, createdAt: new Date().toISOString() } });

    const done = await evaluate(1, SHA_1);

    expect(done).toMatchObject({ status: 'PENDING_PIPELINE', decidedAt: null });
  });

  it('CHAL-13 teste reprovado recusa o avanço e lista os testes, com o resultado de cada um', async () => {
    const failing = tests(1);
    failing[1]!.passed = false;
    mockEvaluation(BASE, SHA_1, { run: green(SHA_1).run, results: { sha: SHA_1, steps: [{ step: 1, tests: failing }] } });

    const done = await evaluate(1, SHA_1);

    expect(done).toMatchObject({ status: 'REJECTED_TESTS', testResults: failing });
    expect(await run()).toMatchObject({ stepsDone: 0, currentStep: 1 });
  });

  it('CHAL-14 diff permitido e 100% dos testes passando conclui a etapa e libera a seguinte', async () => {
    mockEvaluation(BASE, SHA_1, green(SHA_1));

    const done = await evaluate(1, SHA_1);

    expect(done).toMatchObject({ status: 'ACCEPTED', testResults: tests(1) });
    expect(await run()).toMatchObject({ stepsDone: 1, currentStep: 2 });
    expect(await prisma.timelineEvent.count({ where: { attemptId, kind: 'STEP_ACCEPTED' } })).toBe(1);
    expect((await submit(1)).body.code).toBe('STEP_NOT_CURRENT');
  });

  it('CHAL-14 pelo endpoint e pela fila: o envio é decidido pelo GitHub e a etapa avança', async () => {
    await pushed(SHA_1, minutesAgo(5));
    mockEvaluation(BASE, SHA_1, green(SHA_1));

    const res = await submit(1);
    const done = await decided(res.body.id);

    expect(done.status).toBe('ACCEPTED');
    expect(await run()).toMatchObject({ stepsDone: 1, currentStep: 2 });
  });

  it('CHAL-15 envio recusado não gasta tentativa, não mexe no prazo e pode ser repetido com o mesmo SHA', async () => {
    const before = await run();
    mockEvaluation(BASE, SHA_1, { files: ['Dockerfile.app'] });
    await evaluate(1, SHA_1);

    await pushed(SHA_1, minutesAgo(1));
    mockEvaluation(BASE, SHA_1, { files: ['Dockerfile.app'] });
    const again = await submit(1);
    const second = await decided(again.body.id);

    expect(second.status).toBe('REJECTED_FILES');
    expect(await prisma.stepSubmission.count({ where: { challengeRunId: runId } })).toBe(2);
    const after = await run();
    expect(after.deadlineAt).toEqual(before.deadlineAt);
    expect(after.deadlineVersion).toBe(before.deadlineVersion);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).challengeTries).toBe(1);
  });

  it('CHAL-12 run de runner próprio, de outro evento ou de outro workflow não vale: etapa reprovada, nada avança', async () => {
    for (const bad of [{ runnerGroup: 'Default' }, { run: { ...green(SHA_1).run, event: 'workflow_dispatch' } }, { run: { ...green(SHA_1).run, path: '.github/workflows/outro.yml' } }]) {
      mockEvaluation(BASE, SHA_1, { ...green(SHA_1), ...bad });
      const done = await evaluate(1, SHA_1);
      expect(done).toMatchObject({ status: 'REJECTED_TESTS', testResults: tests(1, false) });
      nock.cleanAll();
    }
    expect((await run()).stepsDone).toBe(0);
  });

  it('CHAL-12 artefato com o SHA de outro commit não vale', async () => {
    mockEvaluation(BASE, SHA_1, { run: green(SHA_1).run, results: results(SHA_2, 1) });

    expect(await evaluate(1, SHA_1)).toMatchObject({ status: 'REJECTED_TESTS', testResults: tests(1, false) });
  });

  it('CHAL-24 repositório apagado ou SHA que sumiu: o envio vira "Pipeline não encontrado", sem retry nem alerta ao admin', async () => {
    nock('https://api.github.com').get(`${ROOT}/compare/${BASE}...${SHA_1}`).query(true).reply(404, { message: 'Not Found' });

    const done = await evaluate(1, SHA_1);

    expect(done).toMatchObject({ status: 'PIPELINE_NOT_FOUND' });
    expect(done.decidedAt).not.toBeNull();
    expect(await prisma.adminAlert.count()).toBe(0);
  });

  it('CHAL-24 sem webhook, reenviar o mesmo SHA não reinicia a espera de 10 min do pipeline', async () => {
    await prisma.stepSubmission.create({ data: { challengeRunId: runId, step: 1, sha: SHA_1, status: 'PIPELINE_NOT_FOUND', createdAt: minutesAgo(15), decidedAt: minutesAgo(5) } });
    mockEvaluation(BASE, SHA_1, { run: null });

    const again = await evaluate(1, SHA_1);

    expect(again.status).toBe('PIPELINE_NOT_FOUND');
  });

  it('CHAL-20 nada é escrito no repositório do candidato ao avaliar uma etapa', async () => {
    const writes = [vi.spyOn(GithubService.prototype, 'commitFiles'), vi.spyOn(GithubService.prototype, 'createWebhook'), vi.spyOn(GithubService.prototype, 'createRepoFromTemplate')];
    mockEvaluation(BASE, SHA_1, green(SHA_1));

    await evaluate(1, SHA_1);

    expect(writes.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('CHAL-21 sem nenhum push registrado, o SHA vem da branch padrão no GitHub', async () => {
    nock('https://api.github.com').get('/repos/ana/skillproof-ai-engineer-7f3a').reply(200, { default_branch: 'main' });
    nock('https://api.github.com').get('/repos/ana/skillproof-ai-engineer-7f3a/branches/main').reply(200, { commit: { sha: SHA_2 } });
    mockEvaluation(BASE, SHA_2, green(SHA_2));

    const res = await submit(1);
    const done = await decided(res.body.id);

    expect(res.body.sha).toBe(SHA_2);
    expect(done.status).toBe('ACCEPTED');
  });

  it('CHAL-21 sem push e com o GitHub fora do ar, o envio responde 503 e nada é criado', async () => {
    nock('https://api.github.com').get('/repos/ana/skillproof-ai-engineer-7f3a').reply(502, { message: 'Bad Gateway' });

    const res = await submit(1);

    expect(res.status).toBe(503);
    expect(await prisma.stepSubmission.count()).toBe(0);
  });

  it('CHAL-23 enviar de novo sem push novo avalia o SHA mais recente já registrado', async () => {
    await pushed(SHA_1, minutesAgo(10));
    mockEvaluation(BASE, SHA_1, { files: ['Dockerfile.app'] });
    const first = await decided((await submit(1)).body.id);

    mockEvaluation(BASE, SHA_1, { files: ['Dockerfile.app'] });
    const second = await submit(1);

    expect(second.body).toMatchObject({ sha: SHA_1 });
    expect(second.body.id).not.toBe(first.id);
    await decided(second.body.id);
  });

  it('CHAL-25 o prazo terminou com o pipeline rodando: vale o resultado do push recebido dentro do prazo', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { deadlineAt: minutesAgo(1) } });
    await pushed(SHA_1, minutesAgo(3));
    mockEvaluation(BASE, SHA_1, { run: { status: 'completed', conclusion: 'success', createdAt: minutesAgo(3).toISOString() }, results: results(SHA_1, 1) });

    expect((await evaluate(1, SHA_1)).status).toBe('ACCEPTED');
  });

  it('CHAL-16 run criado depois do prazo é ignorado na avaliação', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { deadlineAt: minutesAgo(1) } });
    await pushed(SHA_1, minutesAgo(3));
    mockEvaluation(BASE, SHA_1, { run: { status: 'completed', conclusion: 'success', createdAt: new Date().toISOString() }, results: results(SHA_1, 1) });

    expect(await evaluate(1, SHA_1)).toMatchObject({ status: 'REJECTED_TESTS', testResults: tests(1, false) });
    expect((await run()).stepsDone).toBe(0);
  });

  it('CHAL-09 etapa que não é a atual, desafio vencido e fora da etapa são recusados', async () => {
    const notCurrent = await submit(2);
    expect(notCurrent.status).toBe(409);
    expect(notCurrent.body).toMatchObject({ code: 'STEP_NOT_CURRENT', details: { currentStep: 1 } });

    await prisma.challengeRun.update({ where: { id: runId }, data: { deadlineAt: minutesAgo(1) } });
    expect((await submit(1)).body.code).toBe('INVALID_TRANSITION');

    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'THEORY' } });
    expect((await submit(1)).body.code).toBe('INVALID_TRANSITION');
    expect(await prisma.stepSubmission.count()).toBe(0);
  });
});
