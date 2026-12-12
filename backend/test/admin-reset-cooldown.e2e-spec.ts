import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { signupSession } from './support/helpers';

describe('T60 zerar a carência de um usuário', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminCookie: string;
  let userCookie: string;
  let userId: string;

  async function clean() {
    await prisma.certificate.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
  }

  const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
  const startAttempt = () => request(app.getHttpServer()).post('/v1/attempts').set('Cookie', userCookie).send({ track: 'AI_ENGINEER' });
  const resetCooldown = (id: string, cookie = adminCookie) => request(app.getHttpServer()).post(`/v1/admin/users/${id}/reset-cooldown`).set('Cookie', cookie);

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await clean();
    // Um login só: o limite de login por IP barra um por teste. O access token não depende da
    // linha do usuário, então continua valendo depois da limpeza do beforeEach.
    await signupSession(app, { name: 'Admin', email: 'admin@example.com', password: 'correct-horse-9' });
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    adminCookie = cookiesOf(await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' }));
  });

  beforeEach(async () => {
    const others = { user: { email: { not: 'admin@example.com' } } };
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.refreshToken.deleteMany({ where: others });
    await prisma.user.deleteMany({ where: others.user });
    const signup = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    userCookie = cookiesOf(signup);
    userId = signup.body.user.id;
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
  });

  it('ADM-04 o usuário em carência não inicia tentativa; depois do reset, inicia', async () => {
    const until = new Date(Date.now() + 3 * 86_400_000);
    await prisma.user.update({ where: { id: userId }, data: { cooldownUntil: until } });
    const blocked = await startAttempt();
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('COOLDOWN_ACTIVE');

    const res = await resetCooldown(userId);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil).toBeNull();
    const started = await startAttempt();
    expect(started.status).toBe(201);
    expect(started.body).toMatchObject({ track: 'AI_ENGINEER', status: 'THEORY' });
  });

  it('ADM-04 zerar a carência de quem não está em carência também responde 204 e nada muda', async () => {
    const res = await resetCooldown(userId);

    expect(res.status).toBe(204);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil).toBeNull();
  });

  it('ADM-04 zerar a carência de um usuário não mexe na de outro', async () => {
    const until = new Date(Date.now() + 86_400_000);
    const other = await prisma.user.create({ data: { name: 'Bruno', email: 'bruno@example.com', passwordHash: 'x', cooldownUntil: until } });
    await prisma.user.update({ where: { id: userId }, data: { cooldownUntil: until } });

    await resetCooldown(userId);

    expect((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).cooldownUntil?.toISOString()).toBe(until.toISOString());
  });

  it('ADM-04 usuário que não existe, bem formado ou não, responde 404 NOT_FOUND', async () => {
    for (const id of ['7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f', 'nao-e-um-uuid']) {
      const res = await resetCooldown(id);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    }
  });

  it('ADM-05 usuário comum recebe 403, sem sessão recebe 401, e a carência segue valendo', async () => {
    const until = new Date(Date.now() + 86_400_000);
    await prisma.user.update({ where: { id: userId }, data: { cooldownUntil: until } });

    const common = await resetCooldown(userId, userCookie);
    expect(common.status).toBe(403);
    expect(common.body.code).toBe('FORBIDDEN');

    const anonymous = await request(app.getHttpServer()).post(`/v1/admin/users/${userId}/reset-cooldown`);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe('UNAUTHENTICATED');

    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil?.toISOString()).toBe(until.toISOString());
  });
});
