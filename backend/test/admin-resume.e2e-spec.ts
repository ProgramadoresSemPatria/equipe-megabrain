import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type AttemptStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { PauseAttemptService } from '../src/jobs/pause-attempt.service';
import { signupSession } from './support/helpers';

describe('T60 retomar a tentativa pausada', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminCookie: string;
  let userCookie: string;

  async function clean() {
    await prisma.adminAlert.deleteMany();
    await prisma.defenseSession.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
  }

  const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
  const resume = (id: string, cookie = adminCookie) => request(app.getHttpServer()).post(`/v1/admin/attempts/${id}/resume`).set('Cookie', cookie);

  async function seedAttempt(status: AttemptStatus) {
    const user = await prisma.user.create({ data: { name: 'Ana', email: 'ana@example.com', passwordHash: 'x' } });
    return prisma.attempt.create({ data: { userId: user.id, track: 'AI_ENGINEER', status, theoryTries: 1, challengeTries: 1, defenseTries: status === 'DEFENSE' ? 1 : 0 } });
  }

  // Defesa em andamento com `remainingMs` para responder, pausada pelo serviço real em `pausedAt`.
  async function pausedDefense(remainingMs: number, pausedAt = new Date()) {
    const attempt = await seedAttempt('DEFENSE');
    const session = await prisma.defenseSession.create({
      data: {
        attemptId: attempt.id,
        tryNumber: 1,
        unlockedAt: new Date(pausedAt.getTime() - 60_000),
        startDeadlineAt: new Date(pausedAt.getTime() + 86_400_000),
        startedAt: new Date(pausedAt.getTime() - 30_000),
        totalQuestions: 6,
        turns: [],
        answerDeadlineAt: new Date(pausedAt.getTime() + remainingMs),
      },
    });
    await app.get(PauseAttemptService).pause(attempt.id, 'AI_UNAVAILABLE', 'serviço de IA indisponível', pausedAt);
    return { attempt, session };
  }

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await clean();
    // Um login só por papel: o limite de login por IP barra um por teste. O access token não
    // depende da linha do usuário, então continua valendo depois da limpeza do beforeEach.
    await signupSession(app, { name: 'Admin', email: 'admin@example.com', password: 'correct-horse-9' });
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    adminCookie = cookiesOf(await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' }));
    userCookie = cookiesOf(await signupSession(app, { name: 'Comum', email: 'comum@example.com', password: 'correct-horse-9' }));
  });

  beforeEach(async () => {
    await prisma.adminAlert.deleteMany();
    await prisma.defenseSession.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany({ where: { email: { notIn: ['admin@example.com', 'comum@example.com'] } } });
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
  });

  it('ATT-10 a retomada volta ao estado de onde pausou e recria o prazo com o tempo que restava', async () => {
    // Pausada há 1 hora com 142 s para responder: o tempo parado não pode ser descontado.
    const { attempt, session } = await pausedDefense(142_000, new Date(Date.now() - 3_600_000));
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } })).status).toBe('PAUSED');
    const versionAfterPause = (await prisma.defenseSession.findUniqueOrThrow({ where: { id: session.id } })).deadlineVersion;

    const before = Date.now();
    const res = await resume(attempt.id);
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: attempt.id, status: 'DEFENSE', pausedFrom: null });

    const stored = await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(stored).toMatchObject({ status: 'DEFENSE', pausedFrom: null, frozenDeadlines: null });
    const resumed = await prisma.defenseSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(resumed.answerDeadlineAt!.getTime()).toBeGreaterThanOrEqual(before + 142_000);
    expect(resumed.answerDeadlineAt!.getTime()).toBeLessThanOrEqual(after + 142_000);
    // Os jobs de prazo agendados antes da retomada deixam de valer.
    expect(resumed.deadlineVersion).toBe(versionAfterPause + 1);
  });

  it('ATT-10 a defesa ainda não iniciada recupera o prazo de 24 h para começar com o que restava', async () => {
    const attempt = await seedAttempt('DEFENSE');
    const pausedAt = new Date(Date.now() - 600_000);
    const session = await prisma.defenseSession.create({
      data: { attemptId: attempt.id, tryNumber: 1, unlockedAt: pausedAt, startDeadlineAt: new Date(pausedAt.getTime() + 5_400_000), totalQuestions: 6, turns: [] },
    });
    await app.get(PauseAttemptService).pause(attempt.id, 'AI_UNAVAILABLE', 'serviço de IA indisponível', pausedAt);

    const before = Date.now();
    const res = await resume(attempt.id);
    const after = Date.now();

    expect(res.status).toBe(200);
    const resumed = await prisma.defenseSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(resumed.startDeadlineAt.getTime()).toBeGreaterThanOrEqual(before + 5_400_000);
    expect(resumed.startDeadlineAt.getTime()).toBeLessThanOrEqual(after + 5_400_000);
    expect(resumed.answerDeadlineAt).toBeNull();
  });

  it('ATT-10 resolve os alertas abertos da tentativa e mantém a data dos que já estavam resolvidos', async () => {
    const { attempt } = await pausedDefense(60_000);
    const earlier = new Date('2026-12-12T15:39:00Z');
    const old = await prisma.adminAlert.create({ data: { attemptId: attempt.id, kind: 'GITHUB_UNAVAILABLE', message: 'GitHub fora', resolvedAt: earlier } });

    const res = await resume(attempt.id);

    expect(res.status).toBe(200);
    const alerts = await prisma.adminAlert.findMany({ where: { attemptId: attempt.id } });
    expect(alerts).toHaveLength(2);
    expect(alerts.every((a) => a.resolvedAt !== null)).toBe(true);
    expect(alerts.find((a) => a.id === old.id)?.resolvedAt?.toISOString()).toBe(earlier.toISOString());
    // A resposta já traz o detalhe atualizado.
    expect(res.body.alerts).toHaveLength(2);
    expect(res.body.alerts.every((a: { resolvedAt: string | null }) => a.resolvedAt !== null)).toBe(true);
  });

  it('ATT-10 análise pausada volta a ANALYZING, sem prazo para recriar', async () => {
    const attempt = await seedAttempt('ANALYZING');
    await app.get(PauseAttemptService).pause(attempt.id, 'AI_UNAVAILABLE', 'serviço de IA indisponível');

    const res = await resume(attempt.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ANALYZING', pausedFrom: null });
    expect(await prisma.defenseSession.count()).toBe(0);
  });

  it('ATT-10 tentativa que não está pausada recusa com 409 INVALID_TRANSITION e nada muda', async () => {
    const attempt = await seedAttempt('CHALLENGE');
    const alert = await prisma.adminAlert.create({ data: { attemptId: attempt.id, kind: 'COST_CEILING', message: 'Teto de custo' } });

    const res = await resume(attempt.id);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'INVALID_TRANSITION', details: { status: 'CHALLENGE' } });
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } })).status).toBe('CHALLENGE');
    expect((await prisma.adminAlert.findUniqueOrThrow({ where: { id: alert.id } })).resolvedAt).toBeNull();
  });

  it('ATT-10 duas retomadas ao mesmo tempo: uma vence com 200 e a outra recebe 409', async () => {
    const { attempt, session } = await pausedDefense(60_000);

    const results = await Promise.all([resume(attempt.id), resume(attempt.id)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    // O prazo só foi recriado uma vez: a versão subiu uma única vez além da pausa.
    expect((await prisma.defenseSession.findUniqueOrThrow({ where: { id: session.id } })).deadlineVersion).toBe(2);
  });

  it('ATT-10 tentativa que não existe, bem formada ou não, responde 404 NOT_FOUND', async () => {
    for (const id of ['7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f', 'nao-e-um-uuid']) {
      const res = await resume(id);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    }
  });

  it('ADM-05 usuário comum recebe 403, sem sessão recebe 401, e a tentativa segue pausada', async () => {
    const { attempt } = await pausedDefense(60_000);

    const common = await resume(attempt.id, userCookie);
    expect(common.status).toBe(403);
    expect(common.body.code).toBe('FORBIDDEN');

    const anonymous = await request(app.getHttpServer()).post(`/v1/admin/attempts/${attempt.id}/resume`);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe('UNAUTHENTICATED');

    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } })).status).toBe('PAUSED');
  });
});
