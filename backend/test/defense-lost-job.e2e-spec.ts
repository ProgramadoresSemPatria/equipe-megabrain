import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { DefenseService } from '../src/defense/defense.service';
import { JobsService } from '../src/jobs/jobs.service';
import { DEFENSE_EVALUATE_QUEUE, DEFENSE_QUESTION_QUEUE, RESULTS_FINALIZE_QUEUE } from '../src/jobs/queues';
import { CANDIDATE_FILES, FakeCodeSource, evaluateResponse, nockAi, questionResponse, resetDb, seedDefense, signupSession, turn, useCodeSource, waitFor } from './support/helpers';

vi.setConfig({ testTimeout: 60_000 });

/** DEF-04/DEF-08, RES-01: o envio do job seguinte falha depois do commit; a leitura ou o reenvio do job refaz o passo. */
describe('#126 a defesa não perde o job seguinte', () => {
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
  const answer = (turnIndex: number) => http().post('/v1/attempts/current/defense/answer').set('Cookie', cookie).send({ turnIndex, text: `Resposta ${turnIndex}` });
  const attemptNow = () => prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  // A tabela do pg-boss não é zerada entre testes: conta só os jobs desta tentativa.
  const jobsOf = async (queue: string) => Number((await prisma.$queryRaw<{ n: bigint }[]>`select count(*) as n from pgboss.job where name = ${queue} and data->>'attemptId' = ${attemptId}`)[0]!.n);

  /** O envio à fila `queue` falha `times` vezes (o commit já aconteceu); os demais seguem normais. */
  function failSend(queue: string, times = 1) {
    const jobs = app.get(JobsService);
    const real = jobs.send.bind(jobs) as (...args: unknown[]) => Promise<unknown>;
    let left = times;
    return vi.spyOn(jobs, 'send').mockImplementation(((name: string, ...rest: unknown[]) => {
      if (name === queue && left-- > 0) return Promise.reject(new Error('fila indisponível'));
      return real(name, ...rest);
    }) as never);
  }

  /** Defesa de 2 perguntas, a 2ª aberta: responder fecha a defesa e leva a tentativa a EVALUATING. */
  async function lastQuestionOpen() {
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
    return seeded.session;
  }

  const finishedSession = async () => ((await prisma.defenseSession.findFirst({ where: { attemptId } }))?.finishedAt ? true : null);

  it('DEF-08 a avaliação aprovada cujo envio do results.finalize falhou refaz o envio no reenvio do job', async () => {
    const session = await lastQuestionOpen();
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'EVALUATING' } });
    await prisma.defenseSession.update({ where: { id: session.id }, data: { turns: [turn(1, 'answered'), turn(2, 'answered')], currentIndex: 2, answerDeadlineAt: null } });
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse());
    failSend(RESULTS_FINALIZE_QUEUE);
    const defense = app.get(DefenseService);

    await expect(defense.evaluate({ attemptId, sessionId: session.id })).rejects.toThrow('fila indisponível');
    // A nota já foi gravada; a tentativa fica em EVALUATING, sem job de resultado.
    expect(await finishedSession()).toBe(true);
    expect(await attemptNow()).toMatchObject({ status: 'EVALUATING', defenseScore: 86 });
    expect(await jobsOf(RESULTS_FINALIZE_QUEUE)).toBe(0);

    // O reenvio do job de avaliação (mesma sessão) cai no ramo "já avaliada" e enfileira o resultado.
    await defense.evaluate({ attemptId, sessionId: session.id });
    await waitFor(async () => ((await attemptNow()).status === 'APPROVED' ? true : null));
    expect(await jobsOf(RESULTS_FINALIZE_QUEUE)).toBe(1);
  });

  it('RES-01 o results.finalize que nunca entra na fila pausa a tentativa com alerta RESULTS_JOB_FAILED, não AI_UNAVAILABLE', async () => {
    const session = await lastQuestionOpen();
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'EVALUATING' } });
    await prisma.defenseSession.update({ where: { id: session.id }, data: { turns: [turn(1, 'answered'), turn(2, 'answered')], currentIndex: 2, answerDeadlineAt: null } });
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse());
    failSend(RESULTS_FINALIZE_QUEUE, 99);

    await app.get(JobsService).send(DEFENSE_EVALUATE_QUEUE, { attemptId, sessionId: session.id });

    await waitFor(async () => ((await attemptNow()).status === 'PAUSED' ? true : null));
    const alerts = await prisma.adminAlert.findMany({ where: { attemptId } });
    expect(alerts.map((a) => a.kind)).toEqual(['RESULTS_JOB_FAILED']);
    // A nota ficou gravada e a IA foi chamada uma vez só: os retries caem no ramo "já avaliada".
    expect(await attemptNow()).toMatchObject({ defenseScore: 86 });
  });

  it('DEF-08 ler a defesa com a nota aprovada e sem job de resultado enfileira o results.finalize', async () => {
    const session = await lastQuestionOpen();
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'EVALUATING' } });
    await prisma.defenseSession.update({ where: { id: session.id }, data: { turns: [turn(1, 'answered'), turn(2, 'answered')], currentIndex: 2, answerDeadlineAt: null } });
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse());
    failSend(RESULTS_FINALIZE_QUEUE);
    await expect(app.get(DefenseService).evaluate({ attemptId, sessionId: session.id })).rejects.toThrow();
    expect((await attemptNow()).status).toBe('EVALUATING');

    expect((await get()).status).toBe(200);

    await waitFor(async () => ((await attemptNow()).status === 'APPROVED' ? true : null));
    // Ler várias vezes não empilha jobs enquanto o primeiro existe.
    await get();
    await get();
    expect(await jobsOf(RESULTS_FINALIZE_QUEUE)).toBe(1);
  });

  it('DEF-04 a próxima pergunta perdida depois da resposta é reenfileirada pela leitura, uma vez só', async () => {
    const seeded = await seedDefense(prisma, userId, {
      defense: {
        startedAt: new Date(Date.now() - 600_000),
        totalQuestions: 3,
        currentIndex: 0,
        turns: [turn(1, 'open')],
        answerDeadlineAt: new Date(Date.now() + 200_000),
      },
    });
    attemptId = seeded.attempt.id;
    failSend(DEFENSE_QUESTION_QUEUE);
    nockAi().post('/v1/defense/question').reply(200, questionResponse(2));

    // A resposta é aceita mesmo com o envio falhando; a pergunta 2 nunca foi pedida.
    expect((await answer(1)).status).toBe(202);
    expect(await jobsOf(DEFENSE_QUESTION_QUEUE)).toBe(0);

    const first = await get();
    expect(first.body).toMatchObject({ status: 'IN_PROGRESS', generatingQuestion: true, current: null });
    await waitFor(async () => ((await get()).body.current ? true : null));

    expect(await jobsOf(DEFENSE_QUESTION_QUEUE)).toBe(1);
    expect((await get()).body.current).toMatchObject({ index: 2 });
  });

  it('DEF-04 a 1ª pergunta perdida ao iniciar é reenfileirada no idioma da leitura', async () => {
    const seeded = await seedDefense(prisma, userId);
    attemptId = seeded.attempt.id;
    failSend(DEFENSE_QUESTION_QUEUE);
    let sent: { locale?: string } = {};
    nockAi().post('/v1/defense/question', (body) => ((sent = body), true)).reply(200, questionResponse(1));

    const started = await http().post('/v1/attempts/current/defense/start').set('Cookie', cookie).set('Accept-Language', 'en');
    expect(started.status).toBe(202);
    expect(await jobsOf(DEFENSE_QUESTION_QUEUE)).toBe(0);

    await http().get('/v1/attempts/current/defense').set('Cookie', cookie).set('Accept-Language', 'en');

    await waitFor(async () => ((await get()).body.current ? true : null));
    expect(sent.locale).toBe('en');
  });

  it('DEF-08 a avaliação perdida depois da última resposta é reenfileirada pela leitura', async () => {
    await lastQuestionOpen();
    failSend(DEFENSE_EVALUATE_QUEUE);
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse());

    const res = await answer(2);
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('EVALUATING');
    expect(await jobsOf(DEFENSE_EVALUATE_QUEUE)).toBe(0);

    await get();

    await waitFor(finishedSession);
    expect(await attemptNow()).toMatchObject({ defenseScore: 86 });
    expect(await jobsOf(DEFENSE_EVALUATE_QUEUE)).toBe(1);
  });

  it('DEF-04 sem envio perdido, ler a defesa não enfileira job nenhum', async () => {
    const seeded = await seedDefense(prisma, userId, {
      defense: { startedAt: new Date(Date.now() - 60_000), totalQuestions: 3, currentIndex: 0, turns: [turn(1, 'open')], answerDeadlineAt: new Date(Date.now() + 200_000) },
    });
    attemptId = seeded.attempt.id;

    await get();
    await get();

    expect(await jobsOf(DEFENSE_QUESTION_QUEUE)).toBe(0);
    expect(await jobsOf(DEFENSE_EVALUATE_QUEUE)).toBe(0);
    expect(await jobsOf(RESULTS_FINALIZE_QUEUE)).toBe(0);
  });
});
