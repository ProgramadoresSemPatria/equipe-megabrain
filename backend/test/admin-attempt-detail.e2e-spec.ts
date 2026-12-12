import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { signupSession } from './support/helpers';

describe('T58 detalhe da tentativa no admin', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminCookie: string;
  let userCookie: string;

  // O admin do teste sobrevive à limpeza entre os testes: o AdminGuard confere a role no banco, então o usuário do token precisa existir.
  async function clean(all = false) {
    await prisma.timelineEvent.deleteMany();
    await prisma.integritySignal.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.certificate.deleteMany();
    await prisma.challengeRun.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany({ where: all ? {} : { role: { not: 'ADMIN' } } });
  }

  const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');

  async function seedFullAttempt() {
    const user = await prisma.user.create({
      data: { name: 'Ana Ribeiro', email: 'ana@example.com', passwordHash: 'x', cooldownUntil: new Date('2026-12-20T00:00:00Z') },
    });
    const attempt = await prisma.attempt.create({
      data: {
        userId: user.id,
        track: 'AI_ENGINEER',
        status: 'APPROVED',
        theoryTries: 1,
        challengeTries: 2,
        defenseTries: 1,
        theoryScore: 87,
        challengeScore: 78,
        defenseScore: 86,
        finalScore: 83,
        hasIntegritySignals: true,
        llmCostUsdMicros: 24000,
        endedAt: new Date('2026-12-12T15:44:00Z'),
      },
    });
    await prisma.challengeRun.createMany({
      data: [
        { attemptId: attempt.id, tryNumber: 1, seed: 's1', variant: 'v1', provisionStatus: 'READY', repoUrl: 'https://github.com/ana/primeiro' },
        { attemptId: attempt.id, tryNumber: 2, seed: 's2', variant: 'v2', provisionStatus: 'READY', repoUrl: 'https://github.com/ana/skillproof-ai-engineer-7f3k' },
      ],
    });
    await prisma.integritySignal.createMany({
      data: [
        { attemptId: attempt.id, kind: 'TAB_SWITCH', stage: 'THEORY', occurredAt: new Date('2026-12-12T14:05:10Z'), detail: { questionIndex: 4 } },
        { attemptId: attempt.id, kind: 'TAB_SWITCH', stage: 'THEORY', occurredAt: new Date('2026-12-12T14:16:40Z'), detail: { questionIndex: 9 } },
        { attemptId: attempt.id, kind: 'CONCENTRATED_COMMIT', stage: 'CHALLENGE', occurredAt: new Date('2026-12-12T15:34:00Z'), detail: { commitSharePercent: 84 } },
        { attemptId: attempt.id, kind: 'PASTE_ATTEMPT', stage: 'DEFENSE', occurredAt: new Date('2026-12-12T15:38:20Z'), detail: { turnIndex: 2 } },
      ],
    });
    await prisma.adminAlert.create({
      data: {
        attemptId: attempt.id,
        kind: 'AI_UNAVAILABLE',
        message: 'Serviço de IA sem resposta após 3 tentativas',
        createdAt: new Date('2026-12-12T15:36:00Z'),
        resolvedAt: new Date('2026-12-12T15:39:00Z'),
      },
    });
    await prisma.certificate.create({
      data: {
        code: 'SKP-7F3K-Q9DM',
        attemptId: attempt.id,
        payload: {},
        payloadHash: 'h',
        signature: 's',
        keyId: 'skp-2026-12',
        issuedAt: new Date('2026-12-12T15:44:00Z'),
        expiresAt: new Date('2099-12-12T15:44:00Z'),
        revokedAt: new Date('2026-12-13T10:00:00Z'),
        revokeReason: 'Fraude confirmada',
      },
    });
    await prisma.timelineEvent.createMany({
      data: [
        { attemptId: attempt.id, kind: 'CERT_ISSUED', at: new Date('2026-12-12T15:44:00Z'), data: undefined },
        { attemptId: attempt.id, kind: 'ATTEMPT_STARTED', at: new Date('2026-12-12T13:58:00Z'), data: { track: 'AI_ENGINEER' } },
      ],
    });
    return { user, attempt };
  }

  const detail = (id: string, cookie = adminCookie) => request(app.getHttpServer()).get(`/v1/admin/attempts/${id}`).set('Cookie', cookie);

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await clean(true);
    // Um login só por papel: o limite de login por IP barra um por teste. O access token não
    // depende da linha do usuário, então continua valendo depois da limpeza do beforeEach.
    await signupSession(app, { name: 'Admin', email: 'admin@example.com', password: 'correct-horse-9' });
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    adminCookie = cookiesOf(await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' }));
    userCookie = cookiesOf(await signupSession(app, { name: 'Comum', email: 'comum@example.com', password: 'correct-horse-9' }));
  });

  beforeEach(() => clean());

  afterAll(async () => {
    await clean(true);
    await app.close();
    await prisma.$disconnect();
  });

  it('ADM-02 devolve o detalhe completo: etapas, notas, certificado, repositório, sinais, alertas, custo e linha do tempo', async () => {
    const { user, attempt } = await seedFullAttempt();

    const res = await detail(attempt.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: attempt.id,
      user: { id: user.id, name: 'Ana Ribeiro', email: 'ana@example.com', cooldownUntil: '2026-12-20T00:00:00.000Z' },
      track: 'AI_ENGINEER',
      status: 'APPROVED',
      pausedFrom: null,
      endedAt: '2026-12-12T15:44:00.000Z',
      stageTries: { theory: 1, challenge: 2, defense: 1 },
      scores: { theory: 87, challenge: 78, defense: 86, final: 83 },
      certificate: { code: 'SKP-7F3K-Q9DM', status: 'REVOKED', revokedAt: '2026-12-13T10:00:00.000Z', revokeReason: 'Fraude confirmada' },
      repoUrl: 'https://github.com/ana/skillproof-ai-engineer-7f3k',
      llmCostUsdMicros: 24000,
    });
    expect(res.body.signals.summary).toEqual([
      { kind: 'TAB_SWITCH', stage: 'THEORY', count: 2, refs: [4, 9] },
      { kind: 'PASTE_ATTEMPT', stage: 'DEFENSE', count: 1, refs: [2] },
      { kind: 'CONCENTRATED_COMMIT', stage: 'CHALLENGE', count: 1, refs: [], detail: { commitSharePercent: 84 } },
    ]);
    expect(res.body.signals.items).toHaveLength(4);
    expect(res.body.signals.items[0]).toMatchObject({ kind: 'TAB_SWITCH', stage: 'THEORY', occurredAt: '2026-12-12T14:05:10.000Z', detail: { questionIndex: 4 } });
    expect(res.body.alerts).toEqual([
      {
        id: expect.any(String),
        kind: 'AI_UNAVAILABLE',
        message: 'Serviço de IA sem resposta após 3 tentativas',
        createdAt: '2026-12-12T15:36:00.000Z',
        resolvedAt: '2026-12-12T15:39:00.000Z',
      },
    ]);
    expect(res.body.timeline).toEqual([
      { kind: 'ATTEMPT_STARTED', at: '2026-12-12T13:58:00.000Z', data: { track: 'AI_ENGINEER' } },
      { kind: 'CERT_ISSUED', at: '2026-12-12T15:44:00.000Z', data: null },
    ]);
  });

  it('ADM-02 tentativa recém-criada devolve notas, certificado, repositório, sinais e alertas vazios', async () => {
    const user = await prisma.user.create({ data: { name: 'Bruno', email: 'bruno@example.com', passwordHash: 'x' } });
    const attempt = await prisma.attempt.create({ data: { userId: user.id, track: 'FULL_STACK', status: 'THEORY' } });

    const res = await detail(attempt.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'THEORY',
      endedAt: null,
      scores: { theory: null, challenge: null, defense: null, final: null },
      certificate: null,
      repoUrl: null,
      signals: { summary: [], items: [] },
      alerts: [],
      timeline: [],
    });
  });

  it('INT-04 o usuário comum não vê o detalhe nem os sinais: recebe 403 FORBIDDEN', async () => {
    const { attempt } = await seedFullAttempt();

    const res = await detail(attempt.id, userCookie);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(JSON.stringify(res.body)).not.toContain('TAB_SWITCH');
  });

  it('ADM-05 sem sessão recusa com 401 UNAUTHENTICATED', async () => {
    const { attempt } = await seedFullAttempt();

    const res = await request(app.getHttpServer()).get(`/v1/admin/attempts/${attempt.id}`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('ADM-02 id que não existe, bem formado ou não, responde 404 NOT_FOUND', async () => {
    const unknown = await detail('7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f');
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('NOT_FOUND');

    const malformed = await detail('nao-e-um-uuid');
    expect(malformed.status).toBe(404);
    expect(malformed.body.code).toBe('NOT_FOUND');
  });
});
