import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalize, hashPayload, signPayload } from '../src/certificates/domain/signing';
import { IssueService } from '../src/certificates/issue.service';
import { SigningKeyService } from '../src/certificates/signing-key.service';
import { createApp } from '../src/create-app';
import { resetDb, seedDefense, signupSession } from './support/helpers';

const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');

// Fonte única do status do certificado: a validade é a do payload assinado e a revogação vem da coluna `revokedAt`.
// Se a coluna `expiresAt` divergir do payload, admin, mine, /me, resultado e verificação pública não podem discordar.
describe('status do certificado vem de uma fonte só', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let ownerCookie: string;
  let adminCookie: string;
  let attemptId: string;
  let code: string;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await resetDb(prisma);
    const server = app.getHttpServer();
    ownerCookie = cookiesOf(await signupSession(app, { name: 'Ana Ribeiro', email: 'ana@example.com', password: 'correct-horse-9' }));
    await signupSession(app, { name: 'Admin', email: 'admin@example.com', password: 'correct-horse-9' });
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    adminCookie = cookiesOf(await request(server).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' }));
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    const seeded = await seedDefense(prisma, owner.id, { attempt: { status: 'APPROVED', defenseScore: 86, finalScore: 83 } });
    attemptId = seeded.attempt.id;
    await app.get(IssueService).issue({ attemptId });
    code = (await prisma.certificate.findUniqueOrThrow({ where: { attemptId } })).code;
  });

  afterAll(async () => {
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  /** O que cada superfície mostra para o mesmo certificado: [status, expiresAt]. */
  async function seenEverywhere() {
    const server = app.getHttpServer();
    const [mine, me, result, verify, admin] = await Promise.all([
      request(server).get('/v1/certificates/mine').set('Cookie', ownerCookie),
      request(server).get('/v1/me').set('Cookie', ownerCookie),
      request(server).get('/v1/attempts/current/result').set('Cookie', ownerCookie),
      request(server).get(`/v1/verify/${code}`),
      request(server).get(`/v1/admin/attempts/${attemptId}`).set('Cookie', adminCookie),
    ]);
    for (const res of [mine, me, result, verify, admin]) expect(res.status).toBe(200);
    return {
      mine: [mine.body.status, mine.body.expiresAt],
      me: [me.body.certificate.status, me.body.certificate.expiresAt],
      result: [result.body.certificate.status, result.body.certificate.expiresAt],
      verify: [verify.body.status, verify.body.expiresAt],
      adminStatus: admin.body.certificate.status,
      canStart: me.body.eligibility.canStart,
    };
  }

  async function resignWithExpiry(expiresAt: Date) {
    const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    const payload = { ...(original.payload as object), expiresAt: expiresAt.toISOString() };
    const canonical = canonicalize(payload as never);
    await prisma.certificate.update({ where: { code }, data: { payload, payloadHash: hashPayload(canonical), signature: signPayload(canonical, app.get(SigningKeyService).privateKey) } });
  }

  it('coluna expiresAt no passado com payload vigente: todos continuam VALID, com a validade do payload', async () => {
    const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    const signedExpiry = (original.payload as { expiresAt: string }).expiresAt;
    await prisma.certificate.update({ where: { code }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    try {
      const seen = await seenEverywhere();

      expect(seen).toEqual({
        mine: ['VALID', signedExpiry],
        me: ['VALID', signedExpiry],
        result: ['VALID', signedExpiry],
        verify: ['VALID', signedExpiry],
        adminStatus: 'VALID',
        canStart: false,
      });
    } finally {
      await prisma.certificate.update({ where: { code }, data: { expiresAt: original.expiresAt } });
    }
  });

  it('payload expirado com coluna no futuro: todos mostram EXPIRED, inclusive o admin', async () => {
    const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    const expiredAt = new Date(Date.now() - 1000);
    await resignWithExpiry(expiredAt);
    await prisma.certificate.update({ where: { code }, data: { expiresAt: new Date('2099-01-01T00:00:00Z') } });
    try {
      const seen = await seenEverywhere();

      expect(seen).toEqual({
        mine: ['EXPIRED', expiredAt.toISOString()],
        me: ['EXPIRED', expiredAt.toISOString()],
        result: ['EXPIRED', expiredAt.toISOString()],
        verify: ['EXPIRED', expiredAt.toISOString()],
        adminStatus: 'EXPIRED',
        canStart: true,
      });
    } finally {
      await prisma.certificate.update({
        where: { code },
        data: { payload: original.payload as object, payloadHash: original.payloadHash, signature: original.signature, expiresAt: original.expiresAt },
      });
    }
  });

  it('revogado vem da coluna revokedAt em todas as superfícies', async () => {
    await prisma.certificate.update({ where: { code }, data: { revokedAt: new Date(), revokeReason: 'x' } });
    try {
      const seen = await seenEverywhere();

      expect([seen.mine[0], seen.me[0], seen.result[0], seen.verify[0], seen.adminStatus]).toEqual(['REVOKED', 'REVOKED', 'REVOKED', 'REVOKED', 'REVOKED']);
    } finally {
      await prisma.certificate.update({ where: { code }, data: { revokedAt: null, revokeReason: null } });
    }
  });
});
