import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { JobsService } from '../src/jobs/jobs.service';
import { THEORY_DEADLINE_QUEUE } from '../src/theory/theory.service';

// Banco de 40 questões da trilha, gerado aqui (o `content/` real é de outro dono).
const OPTION_IDS = ['a', 'b', 'c', 'd'];
const bank = Array.from({ length: 40 }, (_, i) => ({
  id: `fs-${String(i + 1).padStart(3, '0')}`,
  version: 'v1',
  track: 'FULL_STACK' as const,
  content: {
    prompt: { pt: `Pergunta ${i + 1}?`, en: `Question ${i + 1}?` },
    options: OPTION_IDS.map((id) => ({ id, text: { pt: `Opção ${id}`, en: `Option ${id}` } })),
    answer: OPTION_IDS[i % 4]!,
    tags: [],
  },
}));
import { signupSession } from './support/helpers';

describe('T32 T33 fluxo e vencimento da teoria', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const originalDemo = process.env.DEMO_MODE;
  let session: string;
  let attemptId: string;

  async function clean() {
    await prisma.theorySession.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.defenseSession.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
    await prisma.question.deleteMany();
  }

  beforeAll(async () => {
    process.env.DEMO_MODE = 'false';
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await clean();
    await prisma.question.createMany({ data: bank });
    const res = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    session = (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    const attempt = await request(app.getHttpServer()).post('/v1/attempts').set('Cookie', session).send({ track: 'FULL_STACK' });
    attemptId = attempt.body.id;
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
    if (originalDemo === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemo;
  });

  const http = () => request(app.getHttpServer());
  const start = () => http().post('/v1/attempts/current/theory/start').set('Cookie', session).set('Accept-Language', 'pt-BR');
  const read = () => http().get('/v1/attempts/current/theory').set('Cookie', session).set('Accept-Language', 'pt-BR');
  const answer = (questionIndex: number, optionId: string) =>
    http().post('/v1/attempts/current/theory/answer').set('Cookie', session).send({ questionIndex, optionId });

  async function currentSession() {
    return prisma.theorySession.findFirstOrThrow({ where: { attemptId }, orderBy: { tryNumber: 'desc' } });
  }

  // Gabarito lido do banco, como só a API conhece.
  async function option(correct: boolean) {
    const s = await currentSession();
    const ref = (s.questions as Array<{ questionId: string; version: string; optionOrder: string[] }>)[s.currentIndex]!;
    const q = bank.find((b) => b.id === ref.questionId)!;
    return { index: s.currentIndex + 1, optionId: correct ? q.content.answer : ref.optionOrder.find((id) => id !== q.content.answer)! };
  }

  async function answerAll(correctCount: number) {
    let last: request.Response | undefined;
    for (let i = 0; i < 15; i++) {
      const { index, optionId } = await option(i < correctCount);
      last = await answer(index, optionId);
      expect(last.status).toBe(200);
    }
    return last!;
  }

  function keysDeep(value: unknown): string[] {
    if (Array.isArray(value)) return value.flatMap(keysDeep);
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...keysDeep(v)]);
    return [];
  }

  it('THEO-03 a questão tem 3 minutos contados no servidor', async () => {
    const res = await start();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', tryNumber: 1, maxTries: 2, totalQuestions: 15, answeredCount: 0, result: null });
    expect(Date.parse(res.body.current.deadlineAt) - Date.parse(res.body.serverTime)).toBe(180_000);
    expect((await currentSession()).questionDeadlineAt?.toISOString()).toBe(res.body.current.deadlineAt);
  });

  it('THEO-02 mostra uma questão por vez, com as alternativas embaralhadas para o candidato', async () => {
    const res = await start();

    expect(res.body.current).toEqual({
      index: 1,
      prompt: expect.stringMatching(/^Pergunta \d+\?$/),
      options: expect.any(Array),
      deadlineAt: expect.any(String),
    });
    const s = await currentSession();
    const orders = (s.questions as Array<{ optionOrder: string[] }>).map((q) => q.optionOrder);
    expect(orders).toHaveLength(15);
    expect(res.body.current.options.map((o: { id: string }) => o.id)).toEqual(orders[0]);
    expect(res.body.current.options.map((o: { text: string }) => o.text)).toEqual(orders[0]!.map((id) => `Opção ${id}`));
    for (const order of orders) expect([...order].sort()).toEqual(OPTION_IDS);
    expect(orders.some((order) => order.join() !== OPTION_IDS.join())).toBe(true);
  });

  it('THEO-04 registra a resposta e mostra a próxima, sem voltar à anterior', async () => {
    await start();
    const first = await option(true);

    const res = await answer(first.index, first.optionId);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', answeredCount: 1, current: { index: 2 }, lastExpiredIndex: null });
    const s = await currentSession();
    expect(s.answers).toEqual([{ index: 1, optionId: first.optionId, correct: true, answeredAt: expect.any(String), expired: false }]);

    const back = await answer(1, first.optionId);
    expect(back.status).toBe(409);
    expect(back.body).toMatchObject({ code: 'QUESTION_INDEX_MISMATCH', details: { currentIndex: 2 } });
    expect((await currentSession()).answers).toHaveLength(1);

    const invalid = await answer(2, 'z');
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_FAILED', details: { fields: [{ field: 'optionId', code: 'INVALID_OPTION' }] } });
    expect((await answer(0, 'a')).status).toBe(400);
  });

  it('THEO-06 recarregar mostra a questão atual com o tempo restante contado no servidor', async () => {
    const started = await start();
    await new Promise((resolve) => setTimeout(resolve, 1_100));

    const reloaded = await read();

    expect(reloaded.status).toBe(200);
    expect(reloaded.body.current).toEqual(started.body.current);
    const remaining = Date.parse(reloaded.body.current.deadlineAt) - Date.parse(reloaded.body.serverTime);
    expect(remaining).toBeLessThan(179_000);
    expect(remaining).toBeGreaterThan(170_000);
    // Iniciar de novo não sorteia outra vez.
    expect((await start()).body.current).toEqual(started.body.current);
    expect(await prisma.theorySession.count({ where: { attemptId } })).toBe(1);
  });

  it('THEO-09 nota 60 ou maior move a tentativa para CHALLENGE', async () => {
    await start();

    const last = await answerAll(9);

    expect(last.body).toMatchObject({
      status: 'PASSED',
      answeredCount: 15,
      current: null,
      result: { score: 60, correctCount: 9, total: 15, passed: true, outcome: 'ADVANCED', cooldownUntil: null },
    });
    expect(await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({ status: 'CHALLENGE', theoryScore: 60 });
    expect((await read()).body.status).toBe('PASSED');
    expect((await start()).status).toBe(409);
  });

  it('VER-09 aprovar a teoria grava um THEORY_DONE com a nota, na mesma transição para CHALLENGE', async () => {
    await start();
    await answerAll(9);

    const events = await prisma.timelineEvent.findMany({ where: { attemptId, kind: 'THEORY_DONE' } });

    expect(events).toHaveLength(1);
    expect(events[0]?.data).toEqual({ score: 60 });
    // Ler de novo e tentar reiniciar não repetem o evento.
    await read();
    await start();
    expect(await prisma.timelineEvent.count({ where: { attemptId, kind: 'THEORY_DONE' } })).toBe(1);
  });

  it('VER-09 reprovar a teoria, com refação ou falha final, não grava THEORY_DONE', async () => {
    await start();
    await expireCurrent(15 * 180_000 + 1_000);
    await read();
    await start();
    await expireCurrent(15 * 180_000 + 1_000);
    await read();

    expect(await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({ status: 'FAILED' });
    expect(await prisma.timelineEvent.count({ where: { attemptId, kind: 'THEORY_DONE' } })).toBe(0);
  });

  it('THEO-01 trilha com menos de 40 questões ativas responde 503 SERVICE_UNAVAILABLE sem vazar detalhes e sem criar sessão', async () => {
    await prisma.question.deleteMany({ where: { id: { gt: 'fs-039' } } });
    const res = await start();
    expect(res.status).toBe(503);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toEqual({ type: 'about:blank', title: 'Trilha sem questões suficientes', status: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(JSON.stringify(res.body)).not.toMatch(/mínimo|39/);
    expect(await prisma.theorySession.count({ where: { attemptId } })).toBe(0);
  });

  it('THEO-11 nenhuma resposta da API contém a alternativa correta', async () => {
    const bodies = [(await start()).body, (await read()).body];
    const { index, optionId } = await option(false);
    bodies.push((await answer(index, optionId)).body);

    for (const body of bodies) {
      expect(keysDeep(body)).not.toContain('answer');
      expect(keysDeep(body)).not.toContain('correct');
      for (const o of body.current.options) expect(Object.keys(o).sort()).toEqual(['id', 'text']);
    }
  });

  it('THEO-10 ATT-06 refazer a teoria depois da 1ª reprovação sorteia um novo conjunto', async () => {
    await start();
    const firstSet = ((await currentSession()).questions as Array<{ questionId: string }>).map((q) => q.questionId);

    const failed = await answerAll(0);
    expect(failed.body).toMatchObject({ status: 'RETRY_AVAILABLE', tryNumber: 1, result: { score: 0, passed: false, outcome: 'RETRY_AVAILABLE' } });
    expect(await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({ status: 'THEORY', theoryTries: 1 });

    const retry = await start();
    expect(retry.body).toMatchObject({ status: 'IN_PROGRESS', tryNumber: 2, answeredCount: 0, current: { index: 1 } });
    const secondSet = ((await currentSession()).questions as Array<{ questionId: string }>).map((q) => q.questionId);
    expect(secondSet).toHaveLength(15);
    expect(secondSet).not.toEqual(firstSet);
  });

  // Leva o prazo da questão atual para o passado, como se o tempo tivesse corrido.
  async function expireCurrent(agoMs = 1_000) {
    const s = await currentSession();
    await prisma.theorySession.update({ where: { id: s.id }, data: { questionDeadlineAt: new Date(Date.now() - agoMs) } });
    return s;
  }

  it('THEO-05 questão vencida conta como errada e a próxima aparece na leitura, sem o job', async () => {
    await start();
    await expireCurrent();

    const res = await read();

    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', answeredCount: 1, current: { index: 2 }, lastExpiredIndex: 1 });
    expect(Date.parse(res.body.current.deadlineAt)).toBeGreaterThan(Date.parse(res.body.serverTime));
    expect((await currentSession()).answers).toEqual([{ index: 1, optionId: null, correct: false, answeredAt: expect.any(String), expired: true }]);
    const late = await answer(1, 'a');
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'QUESTION_INDEX_MISMATCH', details: { currentIndex: 2 } });
  });

  it('THEO-05 responder cancela o job de prazo da questão anterior e agenda o da próxima', async () => {
    await start();
    const { index, optionId } = await option(true);
    expect((await answer(index, optionId)).status).toBe(200);

    const s = await currentSession();
    const jobs = await prisma.$queryRaw<Array<{ state: string; version: number }>>`
      SELECT state::text AS state, (data->>'version')::int AS version FROM pgboss.job
      WHERE name = ${THEORY_DEADLINE_QUEUE} AND data->>'sessionId' = ${s.id} ORDER BY version`;
    expect(jobs).toEqual([
      { state: 'cancelled', version: s.deadlineVersion - 1 },
      { state: 'created', version: s.deadlineVersion },
    ]);
  });

  it('THEO-05 o job de prazo vence a questão sem nenhuma leitura do candidato', async () => {
    await start();
    const s = await expireCurrent();

    await app.get(JobsService).send(THEORY_DEADLINE_QUEUE, { attemptId, sessionId: s.id, version: s.deadlineVersion });

    const deadline = Date.now() + 20_000;
    let current = await currentSession();
    while (current.currentIndex === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      current = await currentSession();
    }
    expect(current.currentIndex).toBe(1);
    expect(current.answers).toEqual([expect.objectContaining({ index: 1, optionId: null, correct: false, expired: true })]);
  }, 25_000);

  it('THEO-08 ATT-06 ATT-07 teoria inteira vencida reprova; na 2ª vez a tentativa falha com carência', async () => {
    await start();
    await expireCurrent(15 * 180_000 + 1_000);

    const first = await read();
    expect(first.body).toMatchObject({ status: 'RETRY_AVAILABLE', answeredCount: 15, result: { score: 0, outcome: 'RETRY_AVAILABLE' } });

    await start();
    await expireCurrent(15 * 180_000 + 1_000);
    const second = await read();

    expect(second.body).toMatchObject({ status: 'FAILED', tryNumber: 2, result: { score: 0, outcome: 'ATTEMPT_FAILED', cooldownUntil: expect.any(String) } });
    const attempt = await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { user: true } });
    expect(attempt).toMatchObject({ status: 'FAILED', endedAt: expect.any(Date) });
    expect(attempt.user.cooldownUntil?.getTime()).toBeGreaterThan(Date.now());
  });
});
