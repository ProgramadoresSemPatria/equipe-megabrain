import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type AttemptStatus, type Track } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { signupSession } from './support/helpers';

describe('T57 lista de tentativas do admin', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminCookie: string;

  // O admin do teste sobrevive à limpeza entre os testes: o AdminGuard confere a role no banco, então o usuário do token precisa existir.
  async function clean(all = false) {
    await prisma.integritySignal.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany({ where: all ? {} : { role: { not: 'ADMIN' } } });
  }

  async function sessionOf(email: string, role: 'USER' | 'ADMIN') {
    const signup = await signupSession(app, { name: 'Conta', email, password: 'correct-horse-9' });
    if (role === 'ADMIN') {
      await prisma.user.update({ where: { email }, data: { role: 'ADMIN' } });
      // O papel vai no access token: um login novo emite o token já com ADMIN.
      const login = await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password: 'correct-horse-9' });
      return (login.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    }
    return (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
  }

  // Um usuário por tentativa: o índice one_active_attempt só admite uma ativa por usuário.
  async function seedAttempt(name: string, track: Track, status: AttemptStatus, opts: { signals?: number; finalScore?: number; updatedAt?: Date } = {}) {
    const user = await prisma.user.create({ data: { name, email: `${name.toLowerCase()}@example.com`, passwordHash: 'x' } });
    const signals = opts.signals ?? 0;
    const attempt = await prisma.attempt.create({
      data: {
        userId: user.id,
        track,
        status,
        finalScore: opts.finalScore ?? null,
        hasIntegritySignals: signals > 0,
        ...(opts.updatedAt ? { updatedAt: opts.updatedAt } : {}),
      },
    });
    for (let i = 0; i < signals; i++) {
      await prisma.integritySignal.create({ data: { attemptId: attempt.id, kind: 'TAB_SWITCH', stage: 'THEORY' } });
    }
    return { attempt, user };
  }

  const list = (query = '', cookie = adminCookie) => request(app.getHttpServer()).get(`/v1/admin/attempts${query}`).set('Cookie', cookie);
  const names = (res: request.Response) => (res.body.items as Array<{ user: { name: string } }>).map((i) => i.user.name);

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await clean(true);
    // Um login só: o limite de tentativas de login por IP barra um login por teste. O access token
    // não depende da linha do usuário, então vale mesmo depois da limpeza do beforeEach.
    adminCookie = await sessionOf('admin@example.com', 'ADMIN');
  });

  beforeEach(() => clean());

  afterAll(async () => {
    await clean(true);
    await app.close();
    await prisma.$disconnect();
  });

  it('ADM-05 sem sessão recusa com 401 e usuário comum com 403', async () => {
    const anonymous = await request(app.getHttpServer()).get('/v1/admin/attempts');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe('UNAUTHENTICATED');

    const common = await list('', await sessionOf('comum@example.com', 'USER'));
    expect(common.status).toBe(403);
    expect(common.body.code).toBe('FORBIDDEN');
  });

  it('ADM-01 lista tentativas com usuário, trilha, status, nota, sinais e data, mais recentes primeiro', async () => {
    const old = new Date('2026-12-10T10:00:00Z');
    const recent = new Date('2026-12-11T10:00:00Z');
    const { attempt: first, user: ana } = await seedAttempt('Ana', 'AI_ENGINEER', 'APPROVED', { signals: 3, finalScore: 83, updatedAt: old });
    const { attempt: second } = await seedAttempt('Bruno', 'FULL_STACK', 'CHALLENGE', { updatedAt: recent });

    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(res.body.items[0]).toMatchObject({ id: second.id, track: 'FULL_STACK', status: 'CHALLENGE', finalScore: null, signalCount: 0 });
    expect(res.body.items[1]).toEqual({
      id: first.id,
      user: { id: ana.id, name: 'Ana', email: 'ana@example.com' },
      track: 'AI_ENGINEER',
      status: 'APPROVED',
      finalScore: 83,
      signalCount: 3,
      updatedAt: old.toISOString(),
    });
  });

  it('ADM-01 signalCount conta todos os sinais da tentativa e bate com signals.items.length do detalhe', async () => {
    const { attempt } = await seedAttempt('Ana', 'AI_ENGINEER', 'DEFENSE');
    // Vários tipos e etapas, inclusive os gerados só pela API: `signals.summary` agrupa, mas a contagem é de itens.
    await prisma.integritySignal.createMany({
      data: [
        { attemptId: attempt.id, kind: 'TAB_SWITCH', stage: 'THEORY' },
        { attemptId: attempt.id, kind: 'TAB_SWITCH', stage: 'THEORY' },
        { attemptId: attempt.id, kind: 'PASTE_ATTEMPT', stage: 'DEFENSE' },
        { attemptId: attempt.id, kind: 'CONCENTRATED_COMMIT', stage: 'CHALLENGE', detail: { commitSharePercent: 84 } },
      ],
    });

    const { signalCount } = (await list()).body.items[0];
    const detail = await request(app.getHttpServer()).get(`/v1/admin/attempts/${attempt.id}`).set('Cookie', adminCookie);

    expect(signalCount).toBe(4);
    expect(detail.body.signals.items).toHaveLength(signalCount);
    expect(detail.body.signals.summary.length).toBeLessThan(signalCount);
  });

  it('ADM-01 sem tentativas devolve página vazia com total 0', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
  });

  describe('filtros', () => {
    beforeEach(async () => {
      await seedAttempt('Ana', 'AI_ENGINEER', 'APPROVED', { signals: 2, finalScore: 83, updatedAt: new Date('2026-12-11T01:00:00Z') });
      await seedAttempt('Bruno', 'FULL_STACK', 'CHALLENGE', { updatedAt: new Date('2026-12-11T02:00:00Z') });
      await seedAttempt('Carla', 'DATA_ENGINEER', 'PAUSED', { signals: 1, updatedAt: new Date('2026-12-11T03:00:00Z') });
      await seedAttempt('Diego', 'AI_ENGINEER', 'FAILED', { finalScore: 55, updatedAt: new Date('2026-12-11T04:00:00Z') });
      await seedAttempt('Elisa', 'FULL_STACK', 'THEORY', { updatedAt: new Date('2026-12-11T05:00:00Z') });
      await seedAttempt('Felipe', 'AI_ENGINEER', 'DEFENSE', { signals: 5, updatedAt: new Date('2026-12-11T06:00:00Z') });
    });

    it('ADM-01 filtra por uma trilha', async () => {
      const res = await list('?track=AI_ENGINEER');
      expect(names(res)).toEqual(['Felipe', 'Diego', 'Ana']);
      expect(res.body.total).toBe(3);
    });

    it('ADM-01 filtra por várias trilhas', async () => {
      const res = await list('?track=FULL_STACK&track=DATA_ENGINEER');
      expect(names(res)).toEqual(['Elisa', 'Carla', 'Bruno']);
    });

    it('ADM-01 IN_PROGRESS reúne os status em andamento e deixa de fora os encerrados e pausados', async () => {
      const res = await list('?status=IN_PROGRESS');
      expect(names(res)).toEqual(['Felipe', 'Elisa', 'Bruno']);
    });

    it('ADM-01 filtra por PAUSED, APPROVED e FAILED, cada um no seu grupo', async () => {
      expect(names(await list('?status=PAUSED'))).toEqual(['Carla']);
      expect(names(await list('?status=APPROVED'))).toEqual(['Ana']);
      expect(names(await list('?status=FAILED'))).toEqual(['Diego']);
    });

    it('ADM-01 combina vários grupos de status', async () => {
      const res = await list('?status=PAUSED&status=FAILED');
      expect(names(res)).toEqual(['Diego', 'Carla']);
    });

    it('ADM-01 hasSignals=true traz só quem tem sinais e hasSignals=false só quem não tem', async () => {
      const withSignals = await list('?hasSignals=true');
      expect(names(withSignals)).toEqual(['Felipe', 'Carla', 'Ana']);
      expect(withSignals.body.items.map((i: { signalCount: number }) => i.signalCount)).toEqual([5, 1, 2]);

      expect(names(await list('?hasSignals=false'))).toEqual(['Elisa', 'Diego', 'Bruno']);
    });

    it('ADM-01 combina trilha, status e sinais (todos precisam valer)', async () => {
      const res = await list('?track=AI_ENGINEER&status=IN_PROGRESS&status=APPROVED&hasSignals=true');
      expect(names(res)).toEqual(['Felipe', 'Ana']);
      expect(res.body.total).toBe(2);

      expect(names(await list('?track=AI_ENGINEER&status=FAILED&hasSignals=true'))).toEqual([]);
      expect(names(await list('?track=FULL_STACK&status=IN_PROGRESS&hasSignals=false'))).toEqual(['Elisa', 'Bruno']);
    });

    it('ADM-01 pagina com total do filtro inteiro, não só da página', async () => {
      const first = await list('?pageSize=4');
      expect(names(first)).toEqual(['Felipe', 'Elisa', 'Diego', 'Carla']);
      expect(first.body).toMatchObject({ page: 1, pageSize: 4, total: 6 });

      const second = await list('?pageSize=4&page=2');
      expect(names(second)).toEqual(['Bruno', 'Ana']);
      expect(second.body).toMatchObject({ page: 2, pageSize: 4, total: 6 });

      const beyond = await list('?pageSize=4&page=3');
      expect(beyond.body).toMatchObject({ items: [], page: 3, total: 6 });
    });

    it('ADM-01 parâmetro inválido recusa com 400 VALIDATION_FAILED e aponta o campo', async () => {
      const res = await list('?track=DESIGNER&pageSize=101');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.details.fields).toEqual([
        { field: 'track', code: 'INVALID_ENUM' },
        { field: 'pageSize', code: 'OUT_OF_RANGE' },
      ]);
    });
  });
});
