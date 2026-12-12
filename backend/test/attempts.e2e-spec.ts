import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { signupSession } from './support/helpers';

describe('T28 iniciar tentativa e /me', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let session: string;
  let userId: string;

  async function clean() {
    await prisma.timelineEvent.deleteMany();
    await prisma.certificate.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.githubAccount.deleteMany();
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
    userId = res.body.user.id;
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
  });

  const start = (track: unknown) => request(app.getHttpServer()).post('/v1/attempts').set('Cookie', session).send({ track });
  const me = () => request(app.getHttpServer()).get('/v1/me').set('Cookie', session);

  it('VER-09 criar a tentativa grava o evento ATTEMPT_STARTED com a role, para a linha do tempo do admin', async () => {
    const res = await start('AI_ENGINEER');

    const events = await prisma.timelineEvent.findMany({ where: { attemptId: res.body.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'ATTEMPT_STARTED', data: { track: 'AI_ENGINEER' } });
  });

  it('VER-09 tentativa recusada (409) não grava evento nenhum', async () => {
    await start('AI_ENGINEER');
    const second = await start('FULL_STACK');

    expect(second.status).toBe(409);
    expect(await prisma.timelineEvent.count()).toBe(1);
  });

  it('ATT-01 cria a tentativa na role escolhida em THEORY e /me mostra a tentativa ativa', async () => {
    const res = await start('AI_ENGINEER');

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      track: 'AI_ENGINEER',
      status: 'THEORY',
      pausedFrom: null,
      paused: null,
      currentStage: 'THEORY',
      nextDeadlineAt: null,
      challenge: null,
      stages: {
        theory: { state: 'NOT_STARTED', tryNumber: 0, maxTries: 2, score: null, progress: null },
        challenge: { state: 'LOCKED', tryNumber: 0, maxTries: 2, score: null, progress: null },
        defense: { state: 'LOCKED', tryNumber: 0, maxTries: 2, score: null, progress: null },
      },
    });
    expect(await prisma.attempt.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({ userId, track: 'AI_ENGINEER', status: 'THEORY' });

    const body = (await me()).body;
    expect(body.activeAttempt).toEqual(res.body);
    expect(body.eligibility).toEqual({ canStart: false, blockedReason: 'ATTEMPT_ACTIVE', until: null });
  });

  it('ATT-01 role fora da lista é recusada com VALIDATION_FAILED', async () => {
    const res = await start('BACKEND');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', details: { fields: [{ field: 'track', code: 'INVALID_ENUM' }] } });
    expect(await prisma.attempt.count()).toBe(0);
  });

  it('ATT-02 com tentativa ativa, outra tentativa é recusada em qualquer role', async () => {
    expect((await start('AI_ENGINEER')).status).toBe(201);

    const res = await start('DATA_ENGINEER');

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ATTEMPT_ALREADY_ACTIVE');
    expect(await prisma.attempt.count()).toBe(1);
  });

  it('ATT-02 duas requisições simultâneas criam uma só tentativa', async () => {
    const results = await Promise.all([start('AI_ENGINEER'), start('FULL_STACK')]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe('ATTEMPT_ALREADY_ACTIVE');
    expect(await prisma.attempt.count({ where: { userId } })).toBe(1);
  });

  it('ATT-03 em carência a tentativa é recusada e /me mostra a data de fim da carência', async () => {
    const until = new Date(Date.now() + 3 * 86_400_000);
    await prisma.user.update({ where: { id: userId }, data: { cooldownUntil: until } });

    const res = await start('FULL_STACK');

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'COOLDOWN_ACTIVE', details: { until: until.toISOString() } });
    const body = (await me()).body;
    expect(body.cooldownUntil).toBe(until.toISOString());
    expect(body.eligibility).toEqual({ canStart: false, blockedReason: 'COOLDOWN', until: until.toISOString() });
  });

  it('ATT-05 com certificado válido a tentativa é recusada em qualquer role e /me mostra o certificado', async () => {
    const issuedAt = new Date(Date.now() - 86_400_000);
    const expiresAt = new Date(issuedAt.getTime() + 2 * 365 * 86_400_000);
    const approved = await prisma.attempt.create({ data: { userId, track: 'AI_ENGINEER', status: 'APPROVED', finalScore: 88 } });
    await prisma.user.update({ where: { id: userId }, data: { certifiedTrack: 'AI_ENGINEER' } });
    await prisma.certificate.create({
      data: { code: 'SKP-7F3K-Q9DM', attemptId: approved.id, payload: {}, payloadHash: 'h', signature: 's', keyId: 'k', issuedAt, expiresAt },
    });

    for (const track of ['AI_ENGINEER', 'FULL_STACK']) {
      const res = await start(track);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'ALREADY_CERTIFIED', details: { track: 'AI_ENGINEER' } });
    }
    const body = (await me()).body;
    expect(body.activeAttempt).toBeNull();
    expect(body.certificate).toEqual({
      code: 'SKP-7F3K-Q9DM',
      track: 'AI_ENGINEER',
      status: 'VALID',
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      finalScore: 88,
      verifyUrl: 'http://localhost:3000/verify/SKP-7F3K-Q9DM',
    });
    expect(body.eligibility).toEqual({ canStart: false, blockedReason: 'CERTIFIED', until: null });
  });
});
