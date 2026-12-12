import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { scheduleDefenseAnswer, scheduleDefenseStart } from '../src/defense/defense-deadlines';
import { JobsService } from '../src/jobs/jobs.service';
import { CANDIDATE_FILES, FakeCodeSource, nockAi, questionResponse, resetDb, seedDefense, useCodeSource, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 60_000 });

const HOUR = 3_600_000;

describe('T51 prazos da defesa', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let userId: string;
  let attemptId: string;

  beforeAll(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    userId = signup.body.user.id;
    useCodeSource(app, new FakeCodeSource(CANDIDATE_FILES));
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

  const get = () => request(app.getHttpServer()).get('/v1/attempts/current/defense').set('Cookie', cookie);
  const sessions = () => prisma.defenseSession.findMany({ where: { attemptId }, orderBy: { tryNumber: 'asc' } });
  const attemptNow = () => prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });

  async function begin(defense: Record<string, unknown> = {}, attempt: Record<string, unknown> = {}) {
    const seeded = await seedDefense(prisma, userId, { defense, attempt });
    attemptId = seeded.attempt.id;
    return seeded.session;
  }

  // Pergunta aberta como a IA a deixa: 1 respondida e a 2 sem resposta.
  const openTurns = [
    { index: 1, question: 'Pergunta 1?', anchor: { path: 'src/a.py', startLine: 1, endLine: 2 }, answer: 'Resposta 1', answeredAt: '2026-12-12T15:37:40Z', expired: false, locale: 'pt' },
    { index: 2, question: 'Pergunta 2?', anchor: { path: 'src/a.py', startLine: 3, endLine: 4 }, answer: '', answeredAt: null, expired: false, locale: 'pt' },
  ];

  it('DEF-02 e DEF-14 defesa não iniciada em 24 h reprova a etapa e a 2ª tentativa ganha nova janela de 24 h', async () => {
    const past = new Date(Date.now() - 1000);
    await begin({ unlockedAt: new Date(past.getTime() - 24 * HOUR), startDeadlineAt: past });

    const res = await get();

    expect(res.status).toBe(200);
    // Sem nota, mas distinguível de "ainda sem tentativa encerrada": a 1ª foi perdida por prazo (DEF-02).
    expect(res.body).toMatchObject({ status: 'RETRY_AVAILABLE', tryNumber: 1, startedAt: null, result: null, missedStartDeadline: true, paused: null, totalQuestions: 6 });
    expect(Date.parse(res.body.startDeadlineAt) - Date.parse(res.body.unlockedAt)).toBe(24 * HOUR);
    expect(Date.parse(res.body.startDeadlineAt)).toBeGreaterThan(Date.now() + 23 * HOUR);
    const [first, second] = await sessions();
    expect(first).toMatchObject({ tryNumber: 1, score: null });
    expect(first!.finishedAt).not.toBeNull();
    expect(second).toMatchObject({ tryNumber: 2, finishedAt: null, startedAt: null });
    expect(await attemptNow()).toMatchObject({ status: 'DEFENSE', defenseTries: 1, endedAt: null });
  });

  it('DEF-02 a 2ª janela vencida sem iniciar reprova a tentativa e inicia a carência', async () => {
    const past = new Date(Date.now() - 1000);
    await begin({ tryNumber: 2, startDeadlineAt: past, unlockedAt: new Date(past.getTime() - 24 * HOUR) }, { defenseTries: 1 });

    const res = await get();

    expect(res.body).toMatchObject({ status: 'FAILED', tryNumber: 2, result: null, missedStartDeadline: true });
    expect(await attemptNow()).toMatchObject({ status: 'FAILED', defenseTries: 2 });
    expect((await attemptNow()).endedAt).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil!.getTime()).toBeGreaterThan(Date.now() + 2 * 24 * HOUR);
  });

  it('DEF-02 sem nenhuma leitura, o job de prazo vence a janela de início', async () => {
    const session = await begin({ startDeadlineAt: new Date(Date.now() + 1500) });
    await scheduleDefenseStart(app.get(JobsService), session);

    await waitFor(async () => (await sessions()).length === 2);

    expect((await sessions())[0]!.finishedAt).not.toBeNull();
    expect((await attemptNow()).status).toBe('DEFENSE');
  });

  it('DEF-02 a defesa já iniciada não é vencida pelo job de início agendado antes', async () => {
    const session = await begin({ startDeadlineAt: new Date(Date.now() + 1500) });
    await scheduleDefenseStart(app.get(JobsService), session);
    nockAi().post('/v1/defense/question').reply(200, questionResponse(1));
    expect((await request(app.getHttpServer()).post('/v1/attempts/current/defense/start').set('Cookie', cookie)).status).toBe(202);

    await new Promise((resolve) => setTimeout(resolve, 3500));

    expect(await sessions()).toHaveLength(1);
    expect((await sessions())[0]!.finishedAt).toBeNull();
  });

  it('DEF-06 resposta vencida fica vazia e a defesa segue para a próxima pergunta', async () => {
    await begin({ startedAt: new Date(Date.now() - 600_000), turns: openTurns, currentIndex: 1, answerDeadlineAt: new Date(Date.now() - 1000), totalQuestions: 3 }, { defenseTries: 1 });
    nockAi().post('/v1/defense/question').reply(200, questionResponse(3));

    const res = await get();

    expect(res.body.turns[1]).toMatchObject({ index: 2, answer: '', answeredAt: null, expired: true });
    expect(res.body).toMatchObject({ current: null, generatingQuestion: true });
    const next = await waitFor(async () => {
      const state = await get();
      return state.body.current?.index === 3 ? state.body : null;
    });
    expect(next.turns).toHaveLength(2);
  });

  it('DEF-06 sem nenhuma leitura, o job de prazo vence a resposta; a última vencida leva à avaliação', async () => {
    const session = await begin(
      { startedAt: new Date(Date.now() - 600_000), turns: [{ ...openTurns[0]!, index: 1 }, { ...openTurns[1]!, index: 2 }], currentIndex: 1, answerDeadlineAt: new Date(Date.now() + 1500), totalQuestions: 2 },
      { defenseTries: 1 },
    );
    await scheduleDefenseAnswer(app.get(JobsService), session, session.answerDeadlineAt!);

    await waitFor(async () => ((await attemptNow()).status === 'EVALUATING' ? true : null));

    const [only] = await sessions();
    expect((only!.turns as Array<{ expired: boolean }>)[1]).toMatchObject({ expired: true, answer: '' });
  });
});
