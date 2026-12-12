import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { signupSession } from './support/helpers';

describe('T34 registro de sinais de integridade', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let session: string;
  let attemptId: string;

  async function clean() {
    await prisma.integritySignal.deleteMany();
    await prisma.theorySession.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.defenseSession.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
  }

  beforeAll(async () => {
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await clean();
    const res = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    session = (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    const attempt = await request(app.getHttpServer()).post('/v1/attempts').set('Cookie', session).send({ track: 'FULL_STACK' });
    attemptId = attempt.body.id;
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const send = (body: string | object) => http().post('/v1/attempts/current/signals').set('Cookie', session).send(body);
  const at = '2026-12-12T14:05:10Z';

  it('grava o sinal com o horário do servidor e marca hasIntegritySignals', async () => {
    const before = Date.now();
    const res = await send({ kind: 'TAB_SWITCH', stage: 'THEORY', at, leftAt: '2026-12-12T14:05:02Z', returnedAt: at, ref: { questionIndex: 4 } });
    expect(res.status).toBe(204);
    const rows = await prisma.integritySignal.findMany({ where: { attemptId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'TAB_SWITCH', stage: 'THEORY' });
    expect(rows[0]!.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(rows[0]!.detail).toMatchObject({ questionIndex: 4, returnedAt: at });
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).hasIntegritySignals).toBe(true);
  });

  it.each(['WINDOW_BLUR', 'PASTE_ATTEMPT', 'COPY_ATTEMPT'])('aceita %s', async (kind) => {
    expect((await send({ kind, stage: 'DEFENSE', at, ref: { turnIndex: 2 } })).status).toBe(204);
    expect(await prisma.integritySignal.count({ where: { attemptId, kind: kind as 'WINDOW_BLUR' } })).toBe(1);
  });

  it('não muda nota nem estado da tentativa', async () => {
    const before = await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    await send({ kind: 'PASTE_ATTEMPT', stage: 'THEORY', at });
    const after = await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect({ ...after, hasIntegritySignals: false, updatedAt: before.updatedAt }).toEqual(before);
  });

  it('não aparece na rota do candidato', async () => {
    await send({ kind: 'TAB_SWITCH', stage: 'THEORY', at });
    const res = await http().get('/v1/attempts/current').set('Cookie', session);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/signal|TAB_SWITCH|integrity/i);
  });

  it.each([
    [{ kind: 'QUICK_ANSWER_AFTER_RETURN', stage: 'THEORY', at }],
    [{ kind: 'CONCENTRATED_COMMIT', stage: 'THEORY', at }],
    [{ kind: 'TAB_SWITCH', stage: 'CHALLENGE', at }],
    [{ kind: 'TAB_SWITCH', stage: 'THEORY' }],
    [{ kind: 'TAB_SWITCH', stage: 'THEORY', at: 'ontem' }],
    [{ kind: 'TAB_SWITCH', stage: 'THEORY', at, ref: { questionIndex: 0 } }],
    [{}],
  ])('recusa corpo inválido %j', async (body) => {
    const res = await send(body);
    expect(res.status).toBe(400);
    expect(res.body.code ?? res.body.type).toBeDefined();
    expect(await prisma.integritySignal.count()).toBe(0);
  });

  it('exige sessão', async () => {
    expect((await http().post('/v1/attempts/current/signals').send({ kind: 'TAB_SWITCH', stage: 'THEORY', at })).status).toBe(401);
  });

  it('404 sem tentativa ativa', async () => {
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    expect((await send({ kind: 'TAB_SWITCH', stage: 'THEORY', at })).status).toBe(404);
  });
});
