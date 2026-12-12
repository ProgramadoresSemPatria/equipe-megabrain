import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RefreshTokenCleanupService } from '../src/auth/refresh-token-cleanup.service';
import { createApp } from '../src/create-app';

function cookieValue(cookies: string[], name: string): string | undefined {
  const line = cookies.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.split('=')[1];
}
import { signupSession } from './support/helpers';

describe('issue #59: limpeza de refresh tokens revogados/expirados', () => {
  let app: INestApplication;
  let cleanup: RefreshTokenCleanupService;
  const prisma = new PrismaClient();

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    cleanup = app.get(RefreshTokenCleanupService);
  });

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
    await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('remove tokens revogados e expirados, mas preserva o ativo', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    const future = new Date(Date.now() + 60_000);
    const past = new Date(Date.now() - 60_000);
    await prisma.refreshToken.createMany({
      data: [
        { userId: user.id, tokenHash: 'revoked', expiresAt: future, revokedAt: new Date() },
        { userId: user.id, tokenHash: 'expired', expiresAt: past, revokedAt: null },
        { userId: user.id, tokenHash: 'active', expiresAt: future, revokedAt: null },
      ],
    });

    const removed = await cleanup.cleanupExpiredRefreshTokens();

    expect(removed).toBe(2);
    const remaining = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    // O cadastro já emite uma sessão (refresh ativo próprio); some-se ao
    // "active" inserido aqui — o que importa é que revoked/expired sumiram.
    expect(remaining.map((t) => t.tokenHash)).toEqual(expect.arrayContaining(['active']));
    expect(remaining.some((t) => t.tokenHash === 'revoked' || t.tokenHash === 'expired')).toBe(false);
  });

  it('não interfere numa rotação concorrente: o refresh ativo segue funcionando após a limpeza', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: 'ana@example.com', password: 'correct-horse-9' });
    const refreshToken = cookieValue(loginRes.headers['set-cookie'] as unknown as string[], 'refresh_token')!;

    const [refreshRes] = await Promise.all([
      request(app.getHttpServer()).post('/v1/auth/refresh').set('Cookie', `refresh_token=${refreshToken}`),
      cleanup.cleanupExpiredRefreshTokens(),
    ]);

    expect(refreshRes.status).toBe(204);
  });
});
