import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloseJob } from '../src/challenge/close.job';
import { createApp } from '../src/create-app';
import { AnalysisService } from '../src/review/analysis.service';
import { encryptedGhToken } from './support/github-mocks';
import { resetDb, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 30_000 });

const BASE = 'c'.repeat(40);
const SHA_1 = '1'.repeat(40);
const SHA_2 = '2'.repeat(40);
const SHA_LATE = '9'.repeat(40);
const ROOT = '/repos/ana/skillproof-ai-engineer-7f3a';
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

describe('T41 encerrar o desafio', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let attemptId: string;
  let runId: string;
  let closer: CloseJob;
  let enqueue: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    app = await createApp();
    await app.init();
    closer = app.get(CloseJob);
  });

  beforeEach(async () => {
    await resetDb(prisma);
    // A análise tem o seu próprio teste: aqui só interessa que o encerramento a dispare.
    enqueue = vi.spyOn(AnalysisService.prototype, 'enqueue').mockResolvedValue(null);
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
          deadlineAt: new Date(Date.now() + 3_000_000),
          deadlineVersion: 1,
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

  const pushed = (sha: string, receivedAt: Date, afterDeadline = false) => prisma.push.create({ data: { challengeRunId: runId, sha, receivedAt, afterDeadline } });
  const run = () => prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } });
  const attempt = () => prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  const finish = () => request(app.getHttpServer()).post('/v1/attempts/current/challenge/finish').set('Cookie', cookie).send();

  /** O GitHub devolve os commits do diff final e as linhas alteradas de cada um. */
  function mockCommits(sha: string, lines: number[]) {
    const gh = nock('https://api.github.com');
    gh.get(`${ROOT}/compare/${BASE}...${sha}`).query(true).reply(200, { commits: lines.map((_, i) => ({ sha: `${i}`.repeat(40) })) });
    lines.forEach((total, i) => gh.get(`${ROOT}/commits/${`${i}`.repeat(40)}`).reply(200, { stats: { total } }));
  }

  it('CHAL-17 "Finalizar" fixa o último SHA recebido dentro do prazo, ignora o de fora e leva a tentativa para ANALYZING', async () => {
    await pushed(SHA_1, minutesAgo(20));
    await pushed(SHA_2, minutesAgo(10));
    await pushed(SHA_LATE, minutesAgo(1), true);
    mockCommits(SHA_2, [50, 50]);

    const res = await finish();
    await waitFor(async () => (await run()).closedAt);

    expect(res.status).toBe(202);
    expect(await run()).toMatchObject({ finalSha: SHA_2 });
    expect((await attempt()).status).toBe('ANALYZING');
    expect(enqueue).toHaveBeenCalledWith(attemptId, 'en');
    expect(await prisma.timelineEvent.findFirst({ where: { attemptId, kind: 'CHALLENGE_CLOSED' } })).toMatchObject({ data: { reason: 'FINISHED', finalSha: SHA_2, stepsDone: 0 } });
  });

  it('CHAL-17 o prazo vencido fecha do mesmo jeito, com o último SHA do prazo, mesmo sem nenhuma leitura do candidato', async () => {
    await pushed(SHA_1, minutesAgo(40));
    await pushed(SHA_LATE, minutesAgo(1), true);
    mockCommits(SHA_1, [100]);
    const { deadlineVersion } = await run();

    await closer.close({ attemptId, runId, reason: 'DEADLINE', version: deadlineVersion });

    expect(await run()).toMatchObject({ finalSha: SHA_1 });
    expect((await attempt()).status).toBe('ANALYZING');
    expect(await prisma.timelineEvent.findFirst({ where: { attemptId, kind: 'CHALLENGE_CLOSED' } })).toMatchObject({ data: { reason: 'DEADLINE' } });
  });

  it('CHAL-17 um prazo que mudou depois do agendamento não fecha o desafio', async () => {
    await closer.close({ attemptId, runId, reason: 'DEADLINE', version: 0 });

    expect((await run()).closedAt).toBeNull();
    expect((await attempt()).status).toBe('CHALLENGE');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('CHAL-17 fechar duas vezes (Finalizar e prazo juntos) leva para a análise uma vez só', async () => {
    await pushed(SHA_1, minutesAgo(5));
    mockCommits(SHA_1, [10, 10]);

    await Promise.all([closer.close({ attemptId, runId, reason: 'FINISHED' }), closer.close({ attemptId, runId, reason: 'DEADLINE' })]);
    nock.cleanAll();
    await closer.close({ attemptId, runId, reason: 'FINISHED' });

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await prisma.timelineEvent.count({ where: { attemptId, kind: 'CHALLENGE_CLOSED' } })).toBe(1);
  });

  it('INT-02 "Finalizar" e prazo ao mesmo tempo gravam o sinal de commit concentrado uma vez só', async () => {
    await pushed(SHA_1, minutesAgo(5));
    mockCommits(SHA_1, [90, 10]);
    mockCommits(SHA_1, [90, 10]);

    await Promise.all([closer.close({ attemptId, runId, reason: 'FINISHED' }), closer.close({ attemptId, runId, reason: 'DEADLINE' })]);

    expect(await prisma.integritySignal.count({ where: { attemptId, kind: 'CONCENTRATED_COMMIT' } })).toBe(1);
  });

  it('CHAL-17 retry do job que fechou mas falhou ao enfileirar a análise enfileira de novo; sem retry, não', async () => {
    await closer.close({ attemptId, runId, reason: 'FINISHED' });
    enqueue.mockClear();

    await closer.close({ attemptId, runId, reason: 'FINISHED' });
    expect(enqueue).not.toHaveBeenCalled();

    await closer.close({ attemptId, runId, reason: 'FINISHED', retry: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('CHAL-17 sem push nenhum o desafio fecha sem SHA final, e com o envio aceito vale o SHA dele', async () => {
    await closer.close({ attemptId, runId, reason: 'FINISHED' });
    expect(await run()).toMatchObject({ finalSha: null });
    expect((await attempt()).status).toBe('ANALYZING');
  });

  it('CHAL-21 sem push, o SHA do último envio aceito vira o SHA final', async () => {
    await prisma.stepSubmission.create({ data: { challengeRunId: runId, step: 1, sha: SHA_1, status: 'ACCEPTED', decidedAt: new Date() } });
    mockCommits(SHA_1, [30, 30]);

    await closer.close({ attemptId, runId, reason: 'FINISHED' });

    expect(await run()).toMatchObject({ finalSha: SHA_1 });
  });

  it('INT-02 commit com 81% das linhas do diff gera o sinal, só de revisão: nenhuma nota muda', async () => {
    await pushed(SHA_1, minutesAgo(5));
    mockCommits(SHA_1, [81, 10, 9]);

    await closer.close({ attemptId, runId, reason: 'FINISHED' });

    expect(await prisma.integritySignal.findMany({ where: { attemptId } })).toMatchObject([{ kind: 'CONCENTRATED_COMMIT', stage: 'CHALLENGE', detail: { sha: SHA_1, percent: 81 } }]);
    expect(await attempt()).toMatchObject({ hasIntegritySignals: true, challengeScore: null, finalScore: null });
  });

  it('INT-02 commit com 80% das linhas não gera o sinal', async () => {
    await pushed(SHA_1, minutesAgo(5));
    mockCommits(SHA_1, [80, 10, 10]);

    await closer.close({ attemptId, runId, reason: 'FINISHED' });

    expect(await prisma.integritySignal.count({ where: { attemptId } })).toBe(0);
    expect((await attempt()).hasIntegritySignals).toBe(false);
  });

  it('INT-02 GitHub fora do ar na hora de calcular o sinal não impede o encerramento: sai com alerta', async () => {
    await pushed(SHA_1, minutesAgo(5));
    nock('https://api.github.com').get(`${ROOT}/compare/${BASE}...${SHA_1}`).query(true).reply(502, { message: 'Bad Gateway' });

    await closer.close({ attemptId, runId, reason: 'FINISHED' });

    expect((await attempt()).status).toBe('ANALYZING');
    expect(await prisma.adminAlert.findMany({ where: { attemptId } })).toMatchObject([{ kind: 'GITHUB_UNAVAILABLE' }]);
  });

  it('CHAL-25 envio em espera cujo pipeline já terminou é avaliado antes de fechar', async () => {
    await pushed(SHA_1, minutesAgo(40));
    await prisma.stepSubmission.create({ data: { challengeRunId: runId, step: 1, sha: SHA_1, status: 'PENDING_PIPELINE', createdAt: minutesAgo(39) } });
    // Compare com arquivo proibido: a avaliação decide sem precisar do run (o que importa aqui é ela ter rodado antes do fechamento).
    nock('https://api.github.com').get(`${ROOT}/compare/${BASE}...${SHA_1}`).query(true).times(2).reply(200, { files: [{ filename: 'Dockerfile.app' }], commits: [{ sha: '0'.repeat(40) }] });
    nock('https://api.github.com').get(`${ROOT}/commits/${'0'.repeat(40)}`).reply(200, { stats: { total: 5 } });

    await closer.close({ attemptId, runId, reason: 'DEADLINE' });

    expect((await prisma.stepSubmission.findFirstOrThrow({ where: { challengeRunId: runId } })).status).toBe('REJECTED_FILES');
    expect((await attempt()).status).toBe('ANALYZING');
  });

  it('CHAL-17 "Finalizar" fora da etapa, sem repositório pronto ou já encerrado é recusado', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { provisionStatus: 'PENDING' } });
    expect((await finish()).body.code).toBe('INVALID_TRANSITION');

    await prisma.challengeRun.update({ where: { id: runId }, data: { provisionStatus: 'READY', closedAt: new Date() } });
    expect((await finish()).status).toBe(409);

    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'THEORY' } });
    expect((await finish()).status).toBe(409);
  });
});
