import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { JobsService } from '../src/jobs/jobs.service';
import { DEFENSE_EVALUATE_QUEUE } from '../src/jobs/queues';
import { CANDIDATE_FILES, FakeCodeSource, evaluateResponse, llmFailure, nockAi, questionResponse, resetDb, seedDefense, turn, useCodeSource, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 60_000 });

describe('T52 avaliar a defesa', () => {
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

  const http = () => request(app.getHttpServer());
  const get = () => http().get('/v1/attempts/current/defense').set('Cookie', cookie).set('Accept-Language', 'pt-BR');
  const attemptNow = () => prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  const sessions = () => prisma.defenseSession.findMany({ where: { attemptId }, orderBy: { tryNumber: 'asc' } });
  const evaluate = async (sessionId: string) => app.get(JobsService).send(DEFENSE_EVALUATE_QUEUE, { attemptId, sessionId });
  const finished = (tryNumber: number) => async () => ((await sessions()).find((s) => s.tryNumber === tryNumber)?.finishedAt ? true : null);

  /** Defesa com todas as perguntas fechadas, esperando a avaliação (a última venceu sem resposta, DEF-06). */
  async function evaluating(extra: { tryNumber?: number; attempt?: Record<string, unknown> } = {}) {
    const seeded = await seedDefense(prisma, userId, {
      attempt: { status: 'EVALUATING', defenseTries: extra.tryNumber ?? 1, ...extra.attempt },
      defense: {
        tryNumber: extra.tryNumber ?? 1,
        startedAt: new Date(Date.now() - 600_000),
        totalQuestions: 3,
        currentIndex: 3,
        turns: [turn(1, 'answered'), turn(2, 'answered'), turn(3, 'expired')],
      },
    });
    attemptId = seeded.attempt.id;
    return seeded.session;
  }

  it('DEF-08 a última resposta enfileira a avaliação: nota igual à soma dos critérios, defesa aprovada', async () => {
    const seeded = await seedDefense(prisma, userId, {
      defense: {
        startedAt: new Date(Date.now() - 600_000),
        totalQuestions: 2,
        currentIndex: 1,
        turns: [turn(1, 'answered'), turn(2, 'open')],
        answerDeadlineAt: new Date(Date.now() + 200_000),
      },
    });
    attemptId = seeded.attempt.id;
    let sent: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
    nockAi().post('/v1/defense/evaluate', (body) => ((sent = body), true)).reply(200, evaluateResponse());

    const res = await http().post('/v1/attempts/current/defense/answer').set('Cookie', cookie).send({ turnIndex: 2, text: 'Calibraria o limiar com o set de eval.' });
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('EVALUATING');
    await waitFor(finished(1));

    const [session] = await sessions();
    expect(session).toMatchObject({ score: 86 });
    const attempt = await attemptNow();
    // O `results.finalize` enfileirado pela defesa aprovada pode já ter levado a tentativa a APPROVED (RES-*).
    expect(attempt).toMatchObject({ defenseScore: 86, status: expect.stringMatching(/^(EVALUATING|APPROVED)$/) });
    expect(await prisma.timelineEvent.findMany({ where: { attemptId, kind: 'DEFENSE_DONE' } })).toHaveLength(1);
    expect(sent.turns.map((t: { answer: string }) => t.answer)).toEqual(['Resposta 1', 'Calibraria o limiar com o set de eval.']);
    expect(sent.files.map((f: { path: string }) => f.path)).toEqual(['src/answer.py', 'src/retriever.py', 'tests/test_mine_x.py']);

    const state = (await get()).body;
    expect(state).toMatchObject({ status: 'PASSED', result: { score: 86, passed: true, outcome: 'ADVANCED' } });
  });

  it('DEF-09 grava nota, justificativa e trechos das respostas de cada critério, com o peso da rubrica', async () => {
    const session = await evaluating();
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse([20, 20, 15, 10, 10]));
    await evaluate(session.id);
    await waitFor(finished(1));

    const stored = (await sessions())[0]!.evaluation as { score: number; criteria: Array<Record<string, unknown>>; turnAssessments: unknown[] };
    expect(stored.score).toBe(75);
    expect(stored.criteria.map((c) => [c.id, c.score, c.maxScore])).toEqual([
      ['CODE_UNDERSTANDING', 20, 25],
      ['DECISION_JUSTIFICATION', 20, 25],
      ['CONCEPT_MASTERY', 15, 20],
      ['PROBLEM_IDENTIFICATION', 10, 15],
      ['IMPROVEMENT_PROPOSALS', 10, 15],
    ]);
    expect(stored.criteria[0]).toMatchObject({ justification: 'Justificativa CODE_UNDERSTANDING', quotes: [{ turnIndex: 1, text: 'trecho CODE_UNDERSTANDING' }], label: { pt: 'Compreensão do próprio código', en: 'Understanding of own code' } });
    expect(stored.turnAssessments).toHaveLength(1);
  });

  it('DEF-11 nota abaixo de 60 na 1ª tentativa reprova a etapa e abre a refação; na 2ª reprova a tentativa com carência', async () => {
    const first = await evaluating();
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse([10, 10, 8, 6, 6]));
    await evaluate(first.id);
    await waitFor(finished(1));

    expect(await attemptNow()).toMatchObject({ status: 'DEFENSE', defenseScore: 40, endedAt: null });
    const [, second] = await sessions();
    expect(second).toMatchObject({ tryNumber: 2, startedAt: null, finishedAt: null });
    expect(second!.startDeadlineAt.getTime() - second!.unlockedAt.getTime()).toBe(86_400_000);
    expect((await get()).body).toMatchObject({ status: 'RETRY_AVAILABLE', tryNumber: 1, result: { score: 40, passed: false, outcome: 'RETRY_AVAILABLE' } });

    // 2ª tentativa: refeita e reprovada de novo.
    await prisma.defenseSession.update({ where: { id: second!.id }, data: { startedAt: new Date(), totalQuestions: 3, currentIndex: 3, turns: [turn(1, 'answered'), turn(2, 'answered'), turn(3, 'answered')] } });
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'EVALUATING', defenseTries: 2 } });
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse([10, 10, 8, 6, 6]));
    await evaluate(second!.id);
    await waitFor(finished(2));

    expect(await attemptNow()).toMatchObject({ status: 'FAILED', defenseScore: 40 });
    expect((await attemptNow()).endedAt).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil!.getTime()).toBeGreaterThan(Date.now() + 2 * 86_400_000);
    expect((await get()).body).toMatchObject({ status: 'FAILED', tryNumber: 2, result: { score: 40, passed: false, outcome: 'ATTEMPT_FAILED' } });
  });

  it('DEF-12 refazer a defesa gera novas perguntas sobre o mesmo SHA, sem repetir as anteriores', async () => {
    const first = await evaluating();
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse([10, 10, 8, 6, 6]));
    await evaluate(first.id);
    await waitFor(finished(1));
    let sent: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
    nockAi().post('/v1/defense/question', (body) => ((sent = body), true)).reply(200, questionResponse(1));

    const started = await http().post('/v1/attempts/current/defense/start').set('Cookie', cookie);
    expect(started.status).toBe(202);
    await waitFor(async () => ((await get()).body.current ? true : null));

    expect(sent.previousQuestions).toEqual(['Pergunta 1 sobre o código?', 'Pergunta 2 sobre o código?', 'Pergunta 3 sobre o código?']);
    expect(sent).toMatchObject({ index: 1, total: 6, history: [] });
    expect(sent.files.map((f: { path: string }) => f.path)).toEqual(['src/answer.py', 'src/retriever.py', 'tests/test_mine_x.py']);
    expect(await attemptNow()).toMatchObject({ defenseTries: 2 });
    expect((await prisma.challengeRun.findMany({ where: { attemptId } }))[0]!.finalSha).toBe('a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f');
  });

  it('REV-06 a avaliação com nota diferente da soma falha 4 vezes e pausa a tentativa sem gravar nada; a retomada reavalia', async () => {
    const session = await evaluating();
    nockAi().post('/v1/defense/evaluate').times(3).reply(502, llmFailure);
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse([23, 21, 17, 13, 12], { score: 99 }));
    await evaluate(session.id);

    const paused = await waitFor(async () => {
      const a = await attemptNow();
      return a.status === 'PAUSED' ? a : null;
    });

    expect(paused).toMatchObject({ pausedFrom: 'EVALUATING', defenseScore: null });
    expect((await prisma.adminAlert.findMany({ where: { attemptId } })).map((a) => a.kind)).toEqual(['AI_UNAVAILABLE']);
    expect((await sessions())[0]).toMatchObject({ score: null, finishedAt: null });

    await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
    const login = await http().post('/v1/auth/login').send({ email: 'ana@example.com', password: 'correct-horse-9' });
    const admin = (login.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse());
    expect((await http().post(`/v1/admin/attempts/${attemptId}/resume`).set('Cookie', admin)).status).toBe(200);

    await waitFor(finished(1));
    expect(await attemptNow()).toMatchObject({ defenseScore: 86, status: expect.stringMatching(/^(EVALUATING|APPROVED)$/) });
  });
});
