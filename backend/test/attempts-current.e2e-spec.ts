import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { PauseAttemptService } from '../src/jobs/pause-attempt.service';
import { signupSession } from './support/helpers';

describe('T29 leitura da tentativa pausada', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let session: string;
  let userId: string;

  async function clean() {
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
    userId = res.body.user.id;
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
  });

  const current = () => request(app.getHttpServer()).get('/v1/attempts/current').set('Cookie', session);

  it('ATT-09 tentativa pausada devolve PAUSED com o tempo congelado e nenhum prazo correndo', async () => {
    const attempt = await prisma.attempt.create({
      data: { userId, track: 'FULL_STACK', status: 'DEFENSE', theoryTries: 1, challengeTries: 1, defenseTries: 1, theoryScore: 87, challengeScore: 78 },
    });
    const now = new Date();
    await prisma.defenseSession.create({
      data: {
        attemptId: attempt.id,
        tryNumber: 1,
        unlockedAt: new Date(now.getTime() - 60_000),
        startDeadlineAt: new Date(now.getTime() + 86_400_000),
        startedAt: new Date(now.getTime() - 30_000),
        totalQuestions: 6,
        turns: [],
        answerDeadlineAt: new Date(now.getTime() + 142_000),
      },
    });
    await app.get(PauseAttemptService).pause(attempt.id, 'AI_UNAVAILABLE', 'serviço de IA indisponível', now);

    const first = await current();
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      id: attempt.id,
      status: 'PAUSED',
      pausedFrom: 'DEFENSE',
      currentStage: 'DEFENSE',
      nextDeadlineAt: null,
      paused: { frozenRemainingSeconds: 142 },
      stages: { theory: { state: 'PASSED', score: 87 }, challenge: { state: 'PASSED', score: 78 }, defense: { state: 'IN_PROGRESS', tryNumber: 1 } },
    });
    expect(Date.parse(first.body.paused.since)).toBeGreaterThan(0);

    // O relógio anda, o tempo congelado não.
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const later = await current();
    expect(later.body.paused).toEqual(first.body.paused);
    expect(later.body.nextDeadlineAt).toBeNull();

    const me = await request(app.getHttpServer()).get('/v1/me').set('Cookie', session);
    expect(me.body.activeAttempt).toEqual(later.body);
  });

  it('ATT-09 sem tentativa devolve 404 NO_ACTIVE_ATTEMPT e sem sessão devolve 401', async () => {
    const res = await current();
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NO_ACTIVE_ATTEMPT');

    expect((await request(app.getHttpServer()).get('/v1/attempts/current')).status).toBe(401);
  });
});
