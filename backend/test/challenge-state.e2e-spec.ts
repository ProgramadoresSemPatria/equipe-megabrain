import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { loadChallengeContent } from '../src/review/challenge-content';
import { encryptedGhToken } from './support/github-mocks';
import { resetDb, signupSession } from './support/helpers';

const BASE = 'c'.repeat(40);
const SHA = '1'.repeat(40);
const content = loadChallengeContent('AI_ENGINEER');
const tests = (step: number, passed = true) => content.steps[step - 1]!.tests.map((name) => ({ name, passed }));
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

describe('T42 estado do desafio', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let attemptId: string;
  let runId: string;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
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
          repoUrl: 'https://github.com/ana/skillproof-ai-engineer-7f3a',
          baseSha: BASE,
          provisionStatus: 'READY',
          deadlineAt: new Date(Date.now() + 3_000_000),
          deadlineVersion: 1,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const get = (language = 'en') => request(app.getHttpServer()).get('/v1/attempts/current/challenge').set('Cookie', cookie).set('Accept-Language', language);
  const submission = (step: number, data: Record<string, unknown>) => prisma.stepSubmission.create({ data: { challengeRunId: runId, step, sha: SHA, createdAt: new Date(), ...data } as never });

  it('CHAL-05 sem desafio iniciado: NOT_STARTED com o login do GitHub; na teoria, 409', async () => {
    await prisma.challengeRun.delete({ where: { id: runId } });
    const res = await get();
    expect(res.body).toMatchObject({ status: 'NOT_STARTED', tryNumber: 0, githubLogin: 'ana', steps: [], repo: null, deadlineAt: null });

    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'THEORY' } });
    expect((await get()).body).toMatchObject({ code: 'STAGE_NOT_AVAILABLE', details: { status: 'THEORY' } });
  });

  it('CHAL-05 em andamento: prazo, repositório, etapa atual e as 3 etapas com instruções no idioma e o marcador preenchido', async () => {
    const res = await get('pt-BR');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', tryNumber: 1, currentStep: 1, repo: { fullName: 'ana/skillproof-ai-engineer-7f3a' }, closed: null, lastPush: null });
    expect(res.body.deadlineAt).toBeTruthy();
    expect(res.body.steps.map((s: { state: string }) => s.state)).toEqual(['IN_PROGRESS', 'LOCKED', 'LOCKED']);
    expect(res.body.steps[0]).toMatchObject({ number: 1, title: content.steps[0]!.title.pt, allowedFiles: content.steps[0]!.allowedFiles, acceptedSha: null, lastSubmission: null });
    expect(res.body.steps[0].instructions).not.toMatch(/\{\{/);
    expect((await get('en-US')).body.steps[0].title).toBe(content.steps[0]!.title.en);
  });

  it('CHAL-11 etapa aguardando o pipeline, e o último push recebido (dentro do prazo ou não)', async () => {
    await submission(1, { status: 'PENDING_PIPELINE' });
    await prisma.push.create({ data: { challengeRunId: runId, sha: SHA, receivedAt: minutesAgo(2), afterDeadline: false } });

    const res = await get();

    expect(res.body.steps[0].lastSubmission).toMatchObject({ status: 'PENDING_PIPELINE', sha: SHA, decidedAt: null, tests: [], passedCount: null });
    expect(res.body.lastPush).toMatchObject({ sha: SHA, afterDeadline: false, pipeline: { status: 'PENDING', steps: [] } });
    expect(res.body).toMatchObject({ pausedFrom: null, paused: null });
  });

  it('CHAL-11 pipeline do último push: RUNNING com run conhecido, COMPLETED com os testes lidos e null sem envio do SHA', async () => {
    await prisma.push.create({ data: { challengeRunId: runId, sha: SHA, receivedAt: minutesAgo(2), afterDeadline: false } });
    expect((await get()).body.lastPush.pipeline).toBeNull();

    const pending = await submission(1, { status: 'PENDING_PIPELINE', workflowRunId: 99n });
    expect((await get()).body.lastPush.pipeline).toEqual({ status: 'RUNNING', steps: [] });

    await prisma.stepSubmission.delete({ where: { id: pending.id } });
    const failing = tests(1);
    failing[0]!.passed = false;
    await submission(1, { status: 'REJECTED_TESTS', decidedAt: new Date(), testResults: failing });
    const { pipeline } = (await get()).body.lastPush;
    expect(pipeline).toMatchObject({ status: 'COMPLETED', steps: [{ step: 1, passed: failing.length - 1, total: failing.length, tests: failing }] });
  });

  it('ATT-10 pausada durante o desafio: status segue IN_PROGRESS, com paused, pausedFrom e prazo null', async () => {
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'PAUSED', pausedFrom: 'CHALLENGE', frozenDeadlines: [{ name: 'CHALLENGE', remainingMs: 2_760_000 }] } });

    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', deadlineAt: null, pausedFrom: 'CHALLENGE', paused: { frozenRemainingSeconds: 2760 } });
    expect(res.body.paused.since).toBeTruthy();
  });

  it('ATT-10 pausada na análise (teto de custo): segue CLOSED, mas com paused para o cliente parar de esperar', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { closedAt: new Date(), finalSha: SHA } });
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'PAUSED', pausedFrom: 'ANALYZING' } });

    expect((await get()).body).toMatchObject({ status: 'CLOSED', pausedFrom: 'ANALYZING', paused: { frozenRemainingSeconds: null } });
  });

  it('ATT-10 pausada depois da análise: o status do desafio vem do estado de origem, não de CLOSED', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { closedAt: new Date() } });
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'PAUSED', pausedFrom: 'DEFENSE', challengeScore: 72 } });

    expect((await get()).body).toMatchObject({ status: 'PASSED', pausedFrom: 'DEFENSE', paused: {} });
  });

  it('ATT-10 pausada na etapa do desafio sem execução: NOT_STARTED com paused; pausada na teoria: 409', async () => {
    await prisma.challengeRun.delete({ where: { id: runId } });
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'PAUSED', pausedFrom: 'CHALLENGE' } });
    expect((await get()).body).toMatchObject({ status: 'NOT_STARTED', pausedFrom: 'CHALLENGE', paused: {} });

    await prisma.attempt.update({ where: { id: attemptId }, data: { pausedFrom: 'THEORY' } });
    expect((await get()).body).toMatchObject({ code: 'STAGE_NOT_AVAILABLE', details: { status: 'PAUSED' } });
  });

  it('CHAL-14 as 3 etapas concluídas: currentStep fica em 3, com todas DONE e o desafio ainda IN_PROGRESS', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { stepsDone: 3, currentStep: 3 } });

    const res = await get();

    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', currentStep: 3 });
    expect(res.body.steps.map((s: { state: string }) => s.state)).toEqual(['DONE', 'DONE', 'DONE']);
  });

  it('CHAL-17 fechado com etapa pendente: a etapa seguinte à última concluída segue IN_PROGRESS e currentStep é null', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { closedAt: new Date(), stepsDone: 1, currentStep: 2 } });
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'FAILED', challengeScore: 20 } });

    const res = await get();

    expect(res.body).toMatchObject({ status: 'FAILED', currentStep: null });
    expect(res.body.steps.map((s: { state: string }) => s.state)).toEqual(['DONE', 'IN_PROGRESS', 'LOCKED']);
  });

  it('CHAL-10 envio recusado por arquivo traz os arquivos e o comando para desfazer', async () => {
    await submission(1, { status: 'REJECTED_FILES', decidedAt: new Date(), forbiddenFiles: ['grader/a.py', "it's.py"] });

    const { lastSubmission } = (await get()).body.steps[0];

    expect(lastSubmission).toMatchObject({ status: 'REJECTED_FILES', forbiddenFiles: ['grader/a.py', "it's.py"], tests: [] });
    expect(lastSubmission.revertCommand).toBe(`git checkout ${BASE} -- 'grader/a.py' 'it'\\''s.py'`);
  });

  it('CHAL-13 teste reprovado lista cada teste e a contagem, e a etapa segue em andamento', async () => {
    const failing = tests(1);
    failing[0]!.passed = false;
    await submission(1, { status: 'REJECTED_TESTS', decidedAt: new Date(), testResults: failing });

    const [step] = (await get()).body.steps;

    expect(step).toMatchObject({ state: 'IN_PROGRESS', acceptedSha: null, testsPassed: null, testsTotal: null });
    expect(step.lastSubmission).toMatchObject({ status: 'REJECTED_TESTS', tests: failing, passedCount: failing.length - 1, totalCount: failing.length });
  });

  it('CHAL-13 etapa concluída: DONE com o SHA aceito e os testes, e a seguinte em andamento', async () => {
    await submission(1, { status: 'REJECTED_TESTS', decidedAt: new Date(), testResults: tests(1, false) });
    await submission(1, { status: 'ACCEPTED', decidedAt: new Date(), testResults: tests(1) });
    await prisma.challengeRun.update({ where: { id: runId }, data: { stepsDone: 1, currentStep: 2 } });

    const res = await get();

    expect(res.body.currentStep).toBe(2);
    expect(res.body.steps.map((s: { state: string }) => s.state)).toEqual(['DONE', 'IN_PROGRESS', 'LOCKED']);
    expect(res.body.steps[0]).toMatchObject({ acceptedSha: SHA, testsPassed: tests(1).length, testsTotal: tests(1).length, lastSubmission: { status: 'ACCEPTED' } });
  });

  it('CHAL-11 envio sem pipeline encontrado aparece como PIPELINE_NOT_FOUND', async () => {
    await submission(1, { status: 'PIPELINE_NOT_FOUND', decidedAt: new Date() });

    expect((await get()).body.steps[0].lastSubmission.status).toBe('PIPELINE_NOT_FOUND');
  });

  it('CHAL-06 a provisão em andamento e com falha aparecem com o erro original do GitHub', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { provisionStatus: 'PENDING', deadlineAt: null } });
    expect((await get()).body).toMatchObject({ status: 'PROVISIONING', currentStep: null, deadlineAt: null });

    await prisma.challengeRun.update({ where: { id: runId }, data: { provisionStatus: 'FAILED', provisionError: 'GITHUB_REPO_CREATE_FAILED: name already exists' } });
    expect((await get()).body).toMatchObject({ status: 'PROVISION_FAILED', provisionError: { code: 'GITHUB_REPO_CREATE_FAILED', message: 'name already exists' } });
  });

  it('CHAL-17 desafio fechado: CLOSED na análise, com SHA final, nota dos testes, motivo e pushes ignorados', async () => {
    const closedAt = new Date();
    await prisma.challengeRun.update({ where: { id: runId }, data: { closedAt, finalSha: SHA, stepsDone: 2, currentStep: 3 } });
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'ANALYZING' } });
    await prisma.timelineEvent.create({ data: { attemptId, kind: 'CHALLENGE_CLOSED', at: closedAt, data: { reason: 'FINISHED' } } });
    const inTime = minutesAgo(10);
    await prisma.push.create({ data: { challengeRunId: runId, sha: SHA, receivedAt: inTime, afterDeadline: false } });
    await prisma.push.create({ data: { challengeRunId: runId, sha: '9'.repeat(40), receivedAt: minutesAgo(1), afterDeadline: true } });

    const res = await get();

    expect(res.body).toMatchObject({ status: 'CLOSED', currentStep: null });
    expect(res.body.closed).toMatchObject({ reason: 'FINISHED', finalSha: SHA, stepsDone: 2, testsScore: 40, lastPushInTimeAt: inTime.toISOString(), ignoredPushes: [{ sha: '9'.repeat(40) }] });
    expect(res.body.lastPush).toMatchObject({ sha: '9'.repeat(40), afterDeadline: true });
  });

  it('CHAL-17 depois da análise: PASSED, RETRY_AVAILABLE e FAILED conforme a nota e a tentativa', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { closedAt: new Date() } });
    const at = (status: 'DEFENSE' | 'CHALLENGE' | 'FAILED', challengeScore: number) => prisma.attempt.update({ where: { id: attemptId }, data: { status, challengeScore } });

    await at('DEFENSE', 72);
    expect((await get()).body.status).toBe('PASSED');
    await at('CHALLENGE', 40);
    expect((await get()).body.status).toBe('RETRY_AVAILABLE');
    await at('FAILED', 40);
    expect((await get()).body.status).toBe('FAILED');
  });

  it('CHAL-05 prazo vencido sem fechar: a leitura enfileira o fechamento, sem fechar na própria requisição', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { deadlineAt: minutesAgo(1) } });

    const res = await get();

    expect(res.body.status).toBe('IN_PROGRESS');
    const jobs = await prisma.$queryRaw<{ n: bigint }[]>`select count(*) as n from pgboss.job where name = 'challenge.close' and data->>'runId' = ${runId}`;
    expect(Number(jobs[0]!.n)).toBeGreaterThanOrEqual(1);
  });
});
