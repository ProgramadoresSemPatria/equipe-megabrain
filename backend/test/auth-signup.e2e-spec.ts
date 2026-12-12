import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HashingService } from '../src/auth/hashing.service';
import { createApp } from '../src/create-app';

describe('auth signup', () => {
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

  function signup(body: Record<string, unknown>) {
    return request(app.getHttpServer()).post('/v1/auth/signup').send(body);
  }

  it('AUTH-01 cria a conta sem abrir sessão (201, sem corpo e sem cookies)', async () => {
    const res = await signup({ name: 'Ana', email: 'ana@example.com', password: '12345678' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({});
    expect(res.headers['set-cookie']).toBeUndefined();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    expect(user).toMatchObject({ name: 'Ana', role: 'USER' });
    expect(await prisma.refreshToken.count({ where: { userId: user.id } })).toBe(0);
  });

  it('AUTH-01 depois do cadastro o login com as mesmas credenciais abre a sessão', async () => {
    await signup({ name: 'Ana', email: 'ana@example.com', password: '12345678' });

    const login = await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'ana@example.com', password: '12345678' });

    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ name: 'Ana', email: 'ana@example.com', role: 'USER' });
  });

  it('AUTH-02 recusa e-mail já cadastrado com 409 EMAIL_TAKEN', async () => {
    await signup({ name: 'Ana', email: 'dup@example.com', password: '12345678' });

    const res = await signup({ name: 'Outra', email: 'dup@example.com', password: '87654321' });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('AUTH-02 uma corrida de cadastro com o mesmo e-mail só aceita um', async () => {
    const payload = { name: 'Ana', email: 'corrida@example.com', password: '12345678' };
    const [a, b] = await Promise.all([signup(payload), signup(payload)]);

    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it('AUTH-03 recusa senha com menos de 8 caracteres indicando o mínimo', async () => {
    const res = await signup({ name: 'Ana', email: 'curta@example.com', password: '1234567' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PASSWORD_TOO_SHORT');
    expect(res.body.details).toEqual({ minLength: 8 });
  });

  it('AUTH-03 valida caracteres Unicode e preserva a senha no cadastro e login', async () => {
    const email = 'unicode@example.com';
    const short = await signup({ name: 'Ana', email, password: '\u{1F600}'.repeat(4) });
    expect(short.status).toBe(400);
    expect(short.body).toMatchObject({ code: 'PASSWORD_TOO_SHORT', details: { minLength: 8 } });

    const password = '\u{1F600}'.repeat(8);
    const created = await signup({ name: 'Ana', email, password });
    expect(created.status).toBe(201);
    const login = await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe(email);
  });

  it('AUTH-03 aplica o limite máximo a caracteres Unicode', async () => {
    const email = 'limite@example.com';
    const invalid = await signup({ name: 'Ana', email, password: '\u{1F600}'.repeat(129) });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'password', code: 'INVALID_PASSWORD' }] },
    });
    const valid = await signup({ name: 'Ana', email, password: '\u{1F600}'.repeat(128) });
    expect(valid.status).toBe(201);
  });

  it('AUTH-03 preserva o login de contas existentes com senha Unicode curta', async () => {
    const email = 'existente@example.com';
    const password = '\u{1F600}'.repeat(4);
    const passwordHash = await new HashingService().hash(password);
    await prisma.user.create({ data: { name: 'Ana', email, passwordHash } });

    const login = await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe(email);
  });

  it('AUTH-04 armazena a senha só como hash argon2id', async () => {
    await signup({ name: 'Ana', email: 'hash@example.com', password: '12345678' });

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'hash@example.com' } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.passwordHash).not.toContain('12345678');
  });
});
