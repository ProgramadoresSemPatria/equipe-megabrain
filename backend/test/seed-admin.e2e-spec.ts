import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedAdmin } from '../prisma/seed';
import { createApp } from '../src/create-app';

const EMAIL = 'admin-do-seed@example.com';
const PASSWORD = 'senha-do-seed-9';
const env = { ADMIN_EMAIL: EMAIL, ADMIN_PASSWORD: PASSWORD } as NodeJS.ProcessEnv;

describe('T88 seed do admin', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  // O login do teste cria um refresh token, que segura a linha do usuário.
  const clean = async () => {
    await prisma.refreshToken.deleteMany({ where: { user: { email: EMAIL } } });
    await prisma.user.deleteMany({ where: { email: EMAIL } });
  };

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await clean();
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
  });

  it('ADM-05 o admin do seed entra e acessa as rotas de admin', async () => {
    expect(await seedAdmin(prisma, env)).toBe('created');
    const login = await request(app.getHttpServer()).post('/v1/auth/login').send({ email: EMAIL, password: PASSWORD });
    expect(login.status).toBe(200);
    const cookie = (login.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');

    const res = await request(app.getHttpServer()).get('/v1/admin/attempts').set('Cookie', cookie);
    expect(res.status).toBe(200);
  });

  it('ADM-05 rodar de novo não duplica nem troca a senha, e não promove um usuário comum', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(await seedAdmin(prisma, { ...env, ADMIN_PASSWORD: 'outra-senha-qualquer-1' })).toBe('exists');
    expect(await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } })).toMatchObject({ id: before.id, passwordHash: before.passwordHash });

    await prisma.user.update({ where: { email: EMAIL }, data: { role: 'USER' } });
    await expect(seedAdmin(prisma, env)).rejects.toThrow('usuário comum');
    expect((await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } })).role).toBe('USER');
  });

  it('ADM-05 sem e-mail ou com senha curta recusa e não grava nada', async () => {
    await clean();
    await expect(seedAdmin(prisma, { ADMIN_PASSWORD: PASSWORD } as NodeJS.ProcessEnv)).rejects.toThrow('inválidos');
    await expect(seedAdmin(prisma, { ...env, ADMIN_PASSWORD: 'curta' })).rejects.toThrow('PASSWORD_TOO_SHORT');
    expect(await prisma.user.count({ where: { email: EMAIL } })).toBe(0);
  });
});
