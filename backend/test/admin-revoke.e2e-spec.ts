import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';

const CODE = 'SKP-7F3K-Q9DM';
const REASON = 'Defesa feita por outra pessoa, confirmada pelo candidato.';
import { signupSession } from './support/helpers';

describe('T59 revogar certificado', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminCookie: string;
  let userCookie: string;

  // O admin do teste sobrevive à limpeza entre os testes: o AdminGuard confere a role no banco, então o usuário do token precisa existir.
  async function clean(all = false) {
    await prisma.certificate.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany({ where: all ? {} : { role: { not: 'ADMIN' } } });
  }

  const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');

  async function seedCertificate(code = CODE) {
    const user = await prisma.user.create({ data: { name: 'Ana', email: 'ana@example.com', passwordHash: 'x' } });
    const attempt = await prisma.attempt.create({ data: { userId: user.id, track: 'AI_ENGINEER', status: 'APPROVED', finalScore: 83 } });
    return prisma.certificate.create({
      data: {
        code,
        attemptId: attempt.id,
        payload: {},
        payloadHash: 'h',
        signature: 's',
        keyId: 'skp-2026-12',
        issuedAt: new Date('2026-12-12T15:44:00Z'),
        expiresAt: new Date('2028-12-12T15:44:00Z'),
      },
    });
  }

  const revoke = (code: string, body: unknown, cookie = adminCookie) =>
    request(app.getHttpServer()).post(`/v1/admin/certificates/${code}/revoke`).set('Cookie', cookie).send(body as object);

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

  it('ADM-03 revoga o certificado com o motivo e devolve código, status REVOKED, data e motivo', async () => {
    await seedCertificate();
    const before = Date.now();

    const res = await revoke(CODE, { reason: REASON });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: CODE, status: 'REVOKED', revokedAt: expect.any(String), revokeReason: REASON });
    expect(Date.parse(res.body.revokedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(res.body.revokedAt)).toBeLessThanOrEqual(Date.now() + 1000);

    const stored = await prisma.certificate.findUniqueOrThrow({ where: { code: CODE } });
    expect(stored.revokeReason).toBe(REASON);
    expect(stored.revokedAt?.toISOString()).toBe(res.body.revokedAt);
  });

  it('ADM-03 a revogação aparece como Revogado no detalhe da tentativa do admin', async () => {
    const cert = await seedCertificate();
    await revoke(CODE, { reason: REASON });

    const detail = await request(app.getHttpServer()).get(`/v1/admin/attempts/${cert.attemptId}`).set('Cookie', adminCookie);

    expect(detail.body.certificate).toMatchObject({ code: CODE, status: 'REVOKED', revokeReason: REASON });
  });

  it('ADM-03 guarda o motivo sem os espaços das pontas', async () => {
    await seedCertificate();

    const res = await revoke(CODE, { reason: '   Fraude confirmada   ' });

    expect(res.status).toBe(200);
    expect(res.body.revokeReason).toBe('Fraude confirmada');
  });

  it('ADM-03 sem motivo recusa com 400 VALIDATION_FAILED e não revoga', async () => {
    await seedCertificate();

    for (const body of [{}, { reason: '' }, { reason: '  ' }, { reason: 'ab' }, { reason: 'a'.repeat(501) }, { reason: 42 }]) {
      const res = await revoke(CODE, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.details.fields).toEqual([{ field: 'reason', code: 'INVALID_REASON' }]);
    }

    const stored = await prisma.certificate.findUniqueOrThrow({ where: { code: CODE } });
    expect(stored.revokedAt).toBeNull();
    expect(stored.revokeReason).toBeNull();
  });

  it('ADM-03 revogar de novo recusa com 409 ALREADY_REVOKED e preserva a primeira revogação', async () => {
    await seedCertificate();
    const first = await revoke(CODE, { reason: REASON });

    const second = await revoke(CODE, { reason: 'Outro motivo qualquer' });

    expect(second.status).toBe(409);
    expect(second.body.code).toBe('ALREADY_REVOKED');
    const stored = await prisma.certificate.findUniqueOrThrow({ where: { code: CODE } });
    expect(stored.revokeReason).toBe(REASON);
    expect(stored.revokedAt?.toISOString()).toBe(first.body.revokedAt);
  });

  it('ADM-03 duas revogações ao mesmo tempo: uma vence com 200 e a outra recebe 409', async () => {
    await seedCertificate();

    const results = await Promise.all([revoke(CODE, { reason: 'Primeiro motivo' }), revoke(CODE, { reason: 'Segundo motivo' })]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200)!;
    const stored = await prisma.certificate.findUniqueOrThrow({ where: { code: CODE } });
    expect(stored.revokeReason).toBe(winner.body.revokeReason);
  });

  it('ADM-03 código que não existe, bem formado ou não, responde 404 CERTIFICATE_NOT_FOUND', async () => {
    await seedCertificate();

    for (const code of ['SKP-AAAA-BBBB', 'codigo-invalido']) {
      const res = await revoke(code, { reason: REASON });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('CERTIFICATE_NOT_FOUND');
    }
  });

  it('ADM-05 usuário comum recebe 403 e sem sessão recebe 401, e o certificado segue válido', async () => {
    await seedCertificate();

    const common = await revoke(CODE, { reason: REASON }, userCookie);
    expect(common.status).toBe(403);
    expect(common.body.code).toBe('FORBIDDEN');

    const anonymous = await request(app.getHttpServer()).post(`/v1/admin/certificates/${CODE}/revoke`).send({ reason: REASON });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe('UNAUTHENTICATED');

    expect((await prisma.certificate.findUniqueOrThrow({ where: { code: CODE } })).revokedAt).toBeNull();
  });
});
