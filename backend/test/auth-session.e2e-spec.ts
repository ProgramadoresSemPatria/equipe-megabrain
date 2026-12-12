import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getStorageToken } from '@nestjs/throttler';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HashingService } from '../src/auth/hashing.service';
import { LOGIN_RATE_LIMIT_MAX_ATTEMPTS } from '../src/auth/domain/login-rate-limit';
import { SessionService } from '../src/auth/session.service';
import { createApp } from '../src/create-app';

function cookieValue(cookies: string[], name: string): string | undefined {
  const line = cookies.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.split('=')[1];
}
import { signupSession } from './support/helpers';

describe('auth session (login, refresh, logout)', () => {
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
    // ISSUE-70: o rate limit do login é por IP; sem isso, as várias tentativas
    // de um teste somariam com as dos testes seguintes (mesmo app, mesmo IP
    // do supertest) e um teste sem relação com rate limit poderia receber 429.
    // `.storage.clear()` só limpa o Map público; o Map interno de expiração
    // de hits não é exposto e ressincronizaria o contador antigo na próxima
    // requisição, então usamos onApplicationShutdown() (público), que limpa
    // os dois sem encerrar a aplicação.
    app.get(getStorageToken()).onApplicationShutdown();
    await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  function login(password: string) {
    return request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'ana@example.com', password });
  }

  it('AUTH-05 informa os campos ausentes no formato do contrato', async () => {
    const res = await request(app.getHttpServer()).post('/v1/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.details.fields).toEqual([
      { field: 'email', code: 'INVALID_EMAIL' },
      { field: 'password', code: 'INVALID_PASSWORD' },
    ]);
  });

  it('AUTH-05 autentica com a senha correta e devolve cookies de sessão', async () => {
    const res = await login('correct-horse-9');

    expect(res.status).toBe(200);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookieValue(cookies, 'access_token')).toBeTruthy();
    expect(cookieValue(cookies, 'refresh_token')).toBeTruthy();
  });

  it('AUTH-05 recusa senha errada com 401 INVALID_CREDENTIALS', async () => {
    const res = await login('senha-errada');

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('ISSUE-65 verifica a senha contra um hash fixo mesmo quando o e-mail não existe', async () => {
    const hashing = app.get(HashingService);
    const verifySpy = vi.spyOn(hashing, 'verify');

    try {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: 'nao-existe@example.com', password: 'qualquer-coisa' });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('INVALID_CREDENTIALS');
      expect(verifySpy).toHaveBeenCalledTimes(1);
    } finally {
      verifySpy.mockRestore();
    }
  });

  it('ISSUE-70 limita por IP as tentativas de login, mesmo com e-mails inexistentes distintos', async () => {
    const requests = Array.from({ length: LOGIN_RATE_LIMIT_MAX_ATTEMPTS + 1 }, (_, i) =>
      request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: `inexistente-${i}@example.com`, password: 'qualquer-coisa' }),
    );
    const responses = await Promise.all(requests);

    const limited = responses.filter((r) => r.status === 429);
    const notLimited = responses.filter((r) => r.status === 401);
    expect(notLimited.length).toBe(LOGIN_RATE_LIMIT_MAX_ATTEMPTS);
    expect(limited.length).toBe(1);
    expect(limited[0]!.body.code).toBe('RATE_LIMITED');
  });

  it('AUTH-06 bloqueia por 15 min no 5º erro consecutivo, mesmo com a senha certa', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await login('senha-errada');
      expect(res.status).toBe(401);
    }

    const before = Date.now();
    const fifth = await login('senha-errada');
    expect(fifth.status).toBe(423);
    expect(fifth.body.code).toBe('LOGIN_LOCKED');
    const lockedUntil = Date.parse(fifth.body.details.lockedUntil);
    expect(lockedUntil).toBeGreaterThanOrEqual(before + 15 * 60_000);
    expect(lockedUntil).toBeLessThanOrEqual(Date.now() + 15 * 60_000);

    const withCorrectPassword = await login('correct-horse-9');
    expect(withCorrectPassword.status).toBe(423);
  });

  it('AUTH-06 uma corrida de 5 logins errados simultâneos ainda bloqueia só no 5º', async () => {
    const attempts = await Promise.all(Array.from({ length: 5 }, () => login('senha-errada')));

    const locked = attempts.filter((r) => r.status === 423);
    const invalid = attempts.filter((r) => r.status === 401);
    expect(locked.length).toBe(1);
    expect(invalid.length).toBe(4);
  });

  it('AUTH-06 uma senha correta concorrendo com a 5ª falha não desfaz o bloqueio', async () => {
    // Senha certa com verificação lenta, para a janela entre "senha confere"
    // e a escrita de reset coincidir com a 5ª falha concorrente gravando o
    // bloqueio primeiro. Determinístico: sem essa demora o teste dependeria
    // de sorte de timing para reproduzir a corrida.
    const slowHashing = {
      verify: async (_hash: string, password: string) => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return password === 'correct-horse-9';
      },
    };
    const slowSession = new SessionService(prisma as never, new JwtService({ secret: 'teste' }), slowHashing as never);

    for (let i = 0; i < 4; i++) {
      await login('senha-errada');
    }

    const [correctResult, fifthWrongResult] = await Promise.allSettled([
      slowSession.login('ana@example.com', 'correct-horse-9'),
      login('senha-errada'),
    ]);

    expect(fifthWrongResult.status).toBe('fulfilled');
    if (fifthWrongResult.status === 'fulfilled') {
      expect(fifthWrongResult.value.status).toBe(423);
    }
    // A senha certa não pode ter emitido sessão: a 5ª falha já travou a
    // conta antes da escrita de reset acontecer.
    expect(correctResult.status).toBe('rejected');

    const stillLocked = await login('correct-horse-9');
    expect(stillLocked.status).toBe(423);
  });

  it('AUTH-07 renova a sessão rotacionando o refresh token', async () => {
    const loginRes = await login('correct-horse-9');
    const cookies = loginRes.headers['set-cookie'] as unknown as string[];
    const refreshToken = cookieValue(cookies, 'refresh_token')!;

    const res = await request(app.getHttpServer()).post('/v1/auth/refresh').set('Cookie', `refresh_token=${refreshToken}`);

    expect(res.status).toBe(204);
    const newCookies = res.headers['set-cookie'] as unknown as string[];
    const newRefreshToken = cookieValue(newCookies, 'refresh_token');
    expect(newRefreshToken).toBeTruthy();
    expect(newRefreshToken).not.toBe(refreshToken);
  });

  it('AUTH-07 uma corrida de dois /refresh com o mesmo cookie só aceita um', async () => {
    const loginRes = await login('correct-horse-9');
    const cookies = loginRes.headers['set-cookie'] as unknown as string[];
    const refreshToken = cookieValue(cookies, 'refresh_token')!;

    const [a, b] = await Promise.all([
      request(app.getHttpServer()).post('/v1/auth/refresh').set('Cookie', `refresh_token=${refreshToken}`),
      request(app.getHttpServer()).post('/v1/auth/refresh').set('Cookie', `refresh_token=${refreshToken}`),
    ]);

    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([204, 401]);
  });

  it('AUTH-07 recusa /refresh sem cookie com 401 UNAUTHENTICATED', async () => {
    const res = await request(app.getHttpServer()).post('/v1/auth/refresh');

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('logout revoga o refresh corrente: um novo /refresh com o mesmo cookie falha', async () => {
    const loginRes = await login('correct-horse-9');
    const cookies = loginRes.headers['set-cookie'] as unknown as string[];
    const refreshToken = cookieValue(cookies, 'refresh_token')!;

    const logoutRes = await request(app.getHttpServer())
      .post('/v1/auth/logout')
      .set('Cookie', `refresh_token=${refreshToken}`);
    expect(logoutRes.status).toBe(204);

    const refreshAfterLogout = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Cookie', `refresh_token=${refreshToken}`);
    expect(refreshAfterLogout.status).toBe(401);
  });
});
