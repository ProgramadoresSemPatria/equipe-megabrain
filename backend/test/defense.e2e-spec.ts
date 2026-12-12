import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { CANDIDATE_FILES, FakeCodeSource, llmFailure, nockAi, questionResponse, resetDb, seedDefense, turn, useCodeSource, waitFor, signupSession } from './support/helpers';

// Cada pergunta passa por um job (~1 s de polling do pg-boss): o fluxo de 6 perguntas passa dos 5 s padrão.
vi.setConfig({ testTimeout: 60_000 });

describe('T50 conduzir a defesa', () => {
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
    useCodeSource(app, new FakeCodeSource({ ...CANDIDATE_FILES, 'src/huge.py': 'x = 1\n' }));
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
  const get = (lang = 'pt-BR') => http().get('/v1/attempts/current/defense').set('Cookie', cookie).set('Accept-Language', lang);
  const start = () => http().post('/v1/attempts/current/defense/start').set('Cookie', cookie).set('Accept-Language', 'pt-BR');
  const answer = (turnIndex: number, text = `Resposta ${turnIndex}`) => http().post('/v1/attempts/current/defense/answer').set('Cookie', cookie).send({ turnIndex, text });

  async function begin(opts: Parameters<typeof seedDefense>[2] = {}) {
    const seeded = await seedDefense(prisma, userId, opts);
    attemptId = seeded.attempt.id;
    return seeded;
  }

  /** Espera a IA gerar a pergunta `index` e devolve o estado com ela como atual. */
  const waitQuestion = (index: number) =>
    waitFor(async () => {
      const res = await get();
      return res.body.current?.index === index ? res.body : null;
    });

  it('DEF-01 antes de iniciar mostra o prazo de 24 horas, a rubrica e nenhuma tentativa usada', async () => {
    await begin();

    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'AWAITING_START', tryNumber: 0, maxTries: 2, startedAt: null, totalQuestions: 6, turns: [], current: null, generatingQuestion: false, result: null, missedStartDeadline: false, paused: null });
    expect(Date.parse(res.body.startDeadlineAt) - Date.parse(res.body.unlockedAt)).toBe(86_400_000);
    expect(res.body.rubric.map((r: { id: string; weight: number }) => [r.id, r.weight])).toEqual([
      ['CODE_UNDERSTANDING', 0.25],
      ['DECISION_JUSTIFICATION', 0.25],
      ['CONCEPT_MASTERY', 0.2],
      ['PROBLEM_IDENTIFICATION', 0.15],
      ['IMPROVEMENT_PROPOSALS', 0.15],
    ]);
  });

  it('DEF-03 conduz 6 perguntas, uma de cada vez, e depois da última a defesa espera a avaliação', async () => {
    await begin({ omittedFiles: ['src/huge.py'] });
    const bodies: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    for (let i = 1; i <= 6; i++) {
      nockAi()
        .post('/v1/defense/question', (body) => (bodies.push(body), true))
        .reply(200, questionResponse(i));
    }

    const started = await start();
    expect(started.status).toBe(202);
    expect(started.body).toMatchObject({ status: 'IN_PROGRESS', tryNumber: 1, current: null, generatingQuestion: true });

    for (let i = 1; i <= 6; i++) {
      const state = await waitQuestion(i);
      expect(state.turns).toHaveLength(i - 1);
      expect(state.current).toMatchObject({ index: i, question: `Pergunta ${i} sobre o código?`, anchor: { path: 'src/retriever.py', startLine: 40, endLine: 43 } });
      const res = await answer(i);
      expect(res.status).toBe(202);
    }

    const after = await get();
    expect(after.body).toMatchObject({ status: 'EVALUATING', current: null, generatingQuestion: false });
    expect(after.body.turns.map((t: { answer: string }) => t.answer)).toEqual(['Resposta 1', 'Resposta 2', 'Resposta 3', 'Resposta 4', 'Resposta 5', 'Resposta 6']);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe('EVALUATING');

    // Cada pedido leva o histórico até ali e os arquivos que a revisão viu (sem os omitidos), na mesma ordem.
    expect(bodies.map((b) => [b.index, b.total, b.history.length])).toEqual([[1, 6, 0], [2, 6, 1], [3, 6, 2], [4, 6, 3], [5, 6, 4], [6, 6, 5]]);
    expect(bodies[2]!.history[1]).toEqual({ question: 'Pergunta 2 sobre o código?', answer: 'Resposta 2' });
    expect(bodies[0]!.files.map((f: { path: string }) => f.path)).toEqual(['src/answer.py', 'src/retriever.py', 'tests/test_mine_x.py']);
    expect(bodies[0]!.previousQuestions).toEqual([]);
    expect(bodies[0]!.investigationPoints).toEqual([{ path: 'src/retriever.py', startLine: 40, endLine: 43, topic: 'Limiar fixo' }]);
  });

  it('DEF-03 recusa responder a uma pergunta que não é a atual e valida o corpo', async () => {
    await begin();
    nockAi().post('/v1/defense/question').reply(200, questionResponse(1));
    await start();
    await waitQuestion(1);

    const wrong = await answer(3);
    expect(wrong.status).toBe(409);
    expect(wrong.body).toMatchObject({ code: 'TURN_INDEX_MISMATCH', details: { currentIndex: 1 } });
    expect((await answer(1, '  ')).status).toBe(400);
    expect((await answer(0)).status).toBe(400);
    expect((await answer(1, 'x'.repeat(20_001))).body).toMatchObject({ code: 'VALIDATION_FAILED', details: { fields: [{ field: 'text', code: 'TOO_LONG' }] } });
    expect((await get()).body.current.index).toBe(1);
  });

  it('DEF-05 cada resposta tem 4 minutos, contados no servidor a partir da pergunta gerada', async () => {
    await begin();
    nockAi().post('/v1/defense/question').reply(200, questionResponse(1));
    await start();

    const state = await waitQuestion(1);

    const remaining = Date.parse(state.current.deadlineAt) - Date.parse(state.serverTime);
    expect(remaining).toBeGreaterThan(235_000);
    expect(remaining).toBeLessThanOrEqual(240_000);
    expect((await prisma.defenseSession.findFirstOrThrow({ where: { attemptId } })).answerDeadlineAt?.toISOString()).toBe(state.current.deadlineAt);
  });

  it('DEF-13 recarregar mostra a conversa até ali e a pergunta atual com o tempo restante', async () => {
    await begin();
    for (const i of [1, 2, 3]) nockAi().post('/v1/defense/question').reply(200, questionResponse(i));
    await start();
    for (const i of [1, 2]) {
      await waitQuestion(i);
      await answer(i);
    }
    await waitQuestion(3);

    const reloaded = await get();

    expect(reloaded.body.turns).toEqual([
      expect.objectContaining({ index: 1, question: 'Pergunta 1 sobre o código?', answer: 'Resposta 1', expired: false, answeredAt: expect.any(String) }),
      expect.objectContaining({ index: 2, answer: 'Resposta 2' }),
    ]);
    expect(reloaded.body.current.index).toBe(3);
    expect(Date.parse(reloaded.body.current.deadlineAt)).toBeGreaterThan(Date.parse(reloaded.body.serverTime));
  });

  it('ATT-10 com a tentativa pausada o GET segue 200 com a conversa e traz a pausa; sem pausa, `paused` é null', async () => {
    await begin({
      attempt: { status: 'PAUSED', pausedFrom: 'EVALUATING', frozenDeadlines: [] },
      defense: { startedAt: new Date(Date.now() - 600_000), totalQuestions: 3, currentIndex: 3, turns: [turn(1, 'answered'), turn(2, 'answered'), turn(3, 'expired')] },
    });

    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'EVALUATING', tryNumber: 1, current: null, missedStartDeadline: false });
    expect(res.body.turns).toHaveLength(3);
    expect(res.body.paused).toEqual({ since: expect.any(String), frozenRemainingSeconds: null, pausedFrom: 'EVALUATING' });
    expect((await start()).status).toBe(409);
  });

  it('DEF-03 sem a defesa liberada responde 409; iniciar de novo não reinicia a conversa', async () => {
    await prisma.attempt.create({ data: { userId, track: 'AI_ENGINEER', status: 'CHALLENGE' } });
    const early = await get();
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ code: 'STAGE_NOT_AVAILABLE', details: { status: 'CHALLENGE' } });
    expect((await start()).status).toBe(409);
    expect((await answer(1)).status).toBe(409);

    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Bia', email: 'bia@example.com', password: 'correct-horse-9' });
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    userId = signup.body.user.id;
    await begin();
    nockAi().post('/v1/defense/question').reply(200, questionResponse(1));
    await start();
    await waitQuestion(1);
    const again = await start();
    expect(again.status).toBe(202);
    expect(again.body.current.index).toBe(1);
  });

  it('REV-06 a IA falhando na pergunta pausa a tentativa com alerta; a retomada gera a pergunta', async () => {
    await begin();
    nockAi().post('/v1/defense/question').times(4).reply(502, llmFailure);
    await start();

    const paused = await waitFor(async () => {
      const a = await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
      return a.status === 'PAUSED' ? a : null;
    });

    expect(paused.pausedFrom).toBe('DEFENSE');
    expect((await prisma.adminAlert.findMany({ where: { attemptId } })).map((a) => a.kind)).toEqual(['AI_UNAVAILABLE']);
    expect((await answer(1)).body).toMatchObject({ code: 'ATTEMPT_PAUSED' });

    await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
    const login = await http().post('/v1/auth/login').send({ email: 'ana@example.com', password: 'correct-horse-9' });
    const admin = (login.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    nockAi().post('/v1/defense/question').reply(200, questionResponse(1));
    expect((await http().post(`/v1/admin/attempts/${attemptId}/resume`).set('Cookie', admin)).status).toBe(200);

    expect((await waitQuestion(1)).current.question).toBe('Pergunta 1 sobre o código?');
  });

  it('ATT-10 com a tentativa pausada a pergunta segue visível e o prazo vem null; ao retomar volta o prazo', async () => {
    await begin();
    nockAi().post('/v1/defense/question').reply(200, questionResponse(1));
    await start();
    const open = await waitQuestion(1);
    expect(typeof open.current.deadlineAt).toBe('string');

    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'PAUSED', pausedFrom: 'DEFENSE' } });
    const paused = await get();

    expect(paused.status).toBe(200);
    expect(paused.body).toMatchObject({ status: 'IN_PROGRESS', current: { index: 1, question: 'Pergunta 1 sobre o código?', deadlineAt: null } });
    expect((await answer(1)).body).toMatchObject({ code: 'ATTEMPT_PAUSED' });

    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'DEFENSE', pausedFrom: null } });
    expect(typeof (await get()).body.current.deadlineAt).toBe('string');
  });
});
