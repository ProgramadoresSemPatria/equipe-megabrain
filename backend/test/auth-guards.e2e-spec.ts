import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { AdminGuard } from '../src/auth/guards';
import { PrismaService } from '../src/prisma/prisma.service';

function fakeContext(user: { sub: string; role: 'USER' | 'ADMIN' } | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}
import { signupSession } from './support/helpers';

describe('auth guards', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();

  beforeAll(async () => {
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('AUTH-07 GET /v1/me sem cookie recusa com 401 UNAUTHENTICATED', async () => {
    const res = await request(app.getHttpServer()).get('/v1/me');

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('AUTH-07 GET /v1/me com access_token inválido recusa com 401', async () => {
    const res = await request(app.getHttpServer()).get('/v1/me').set('Cookie', 'access_token=token-invalido');

    expect(res.status).toBe(401);
  });

  it('AUTH-07 GET /v1/me com sessão válida devolve o usuário', async () => {
    const signup = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    const cookies = signup.headers['set-cookie'] as unknown as string[];
    const accessToken = cookies.find((c) => c.startsWith('access_token='))!.split(';')[0]!.split('=')[1];

    const res = await request(app.getHttpServer()).get('/v1/me').set('Cookie', `access_token=${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: 'Ana', email: 'ana@example.com' });
  });

  async function signupAndLogin(email: string, name = 'Pessoa') {
    const res = await signupSession(app, { name, email, password: 'correct-horse-9' });
    const cookie = (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { cookie, user };
  }

  it('ADM-05 AdminGuard recusa usuário comum com 403 FORBIDDEN', async () => {
    const { user } = await signupAndLogin('comum@example.com');
    const guard = new AdminGuard(app.get(PrismaService));

    await expect(guard.canActivate(fakeContext({ sub: user.id, role: 'USER' }))).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('ADM-05 AdminGuard aceita usuário ADMIN', async () => {
    const { user } = await signupAndLogin('admin@example.com');
    await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
    const guard = new AdminGuard(app.get(PrismaService));

    await expect(guard.canActivate(fakeContext({ sub: user.id, role: 'ADMIN' }))).resolves.toBe(true);
  });

  it('ADM-05 a role vem do banco: JWT antigo de ADMIN não vale depois do rebaixamento', async () => {
    const { cookie, user } = await signupAndLogin('admin@example.com');
    await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
    // O JWT carrega `role` da emissão: refaz o login para o token já sair com ADMIN.
    const adminCookie = (
      await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' })
    )
      .get('Set-Cookie')!
      .map((c) => c.split(';')[0])
      .join('; ');
    const listAttempts = () => request(app.getHttpServer()).get('/v1/admin/attempts').set('Cookie', adminCookie);
    expect(cookie).not.toBe('');
    expect((await listAttempts()).status).toBe(200);

    await prisma.user.update({ where: { id: user.id }, data: { role: 'USER' } });

    const res = await listAttempts();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('ADM-05 usuário removido com JWT ainda válido também recebe 403', async () => {
    await signupAndLogin('admin@example.com');
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    const adminCookie = (
      await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' })
    )
      .get('Set-Cookie')!
      .map((c) => c.split(';')[0])
      .join('; ');
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();

    expect((await request(app.getHttpServer()).get('/v1/admin/attempts').set('Cookie', adminCookie)).status).toBe(403);
  });
});
