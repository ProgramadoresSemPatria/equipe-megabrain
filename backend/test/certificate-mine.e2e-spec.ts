import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalize, hashPayload, signPayload } from '../src/certificates/domain/signing';
import { IssueService } from '../src/certificates/issue.service';
import { SigningKeyService } from '../src/certificates/signing-key.service';
import { createApp } from '../src/create-app';
import { FINAL_SHA, resetDb, seedDefense, signupSession } from './support/helpers';

const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');

describe('T83 GET /v1/certificates/mine', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let ownerCookie: string;
  let emptyCookie: string;
  let code: string;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await resetDb(prisma);
    ownerCookie = cookiesOf(await signupSession(app, { name: 'Ana Ribeiro', email: 'ana@example.com', password: 'correct-horse-9' }));
    emptyCookie = cookiesOf(await signupSession(app, { name: 'Bia', email: 'bia@example.com', password: 'correct-horse-9' }));
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    const { attempt } = await seedDefense(prisma, owner.id, { attempt: { status: 'APPROVED', defenseScore: 86, finalScore: 83 } });
    await app.get(IssueService).issue({ attemptId: attempt.id });
    code = (await prisma.certificate.findUniqueOrThrow({ where: { attemptId: attempt.id } })).code;
  });

  afterAll(async () => {
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const mine = (cookie = ownerCookie) => request(app.getHttpServer()).get('/v1/certificates/mine').set('Cookie', cookie);

  it('CERT-01 certificado válido: devolve o shape MyCertificate com pdfUrl e verifyUrl', async () => {
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });

    const res = await mine();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      code,
      track: 'AI_ENGINEER',
      name: 'Ana Ribeiro',
      status: 'VALID',
      issuedAt: cert.issuedAt.toISOString(),
      expiresAt: cert.expiresAt.toISOString(),
      finalScore: 83,
      stageScores: { theory: 87, challenge: 78, defense: 86 },
      repoUrl: expect.stringMatching(/^https:\/\/github\.com\//),
      finalSha: FINAL_SHA,
      verifyUrl: `http://localhost:3000/verify/${code}`,
      pdfUrl: `/v1/certificates/${code}/pdf`,
    });
  });

  it('CERT-04 a resposta tem dados pessoais: Cache-Control private, no-store', async () => {
    expect((await mine()).headers['cache-control']).toBe('private, no-store');
  });

  it('ADM-03 certificado revogado: status REVOKED', async () => {
    await prisma.certificate.update({ where: { code }, data: { revokedAt: new Date(), revokeReason: 'Defesa feita por outra pessoa.' } });
    try {
      const res = await mine();
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ code, status: 'REVOKED' });
      expect(res.body).not.toHaveProperty('revokeReason');
    } finally {
      await prisma.certificate.update({ where: { code }, data: { revokedAt: null, revokeReason: null } });
    }
  });

  it('VER-12 certificado passado da validade: status EXPIRED, e revogado vence expirado', async () => {
    const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    const expiresAt = new Date(Date.now() - 1000);
    const payload = { ...(original.payload as object), expiresAt: expiresAt.toISOString() };
    const canonical = canonicalize(payload as never);
    await prisma.certificate.update({
      where: { code },
      data: { payload, payloadHash: hashPayload(canonical), signature: signPayload(canonical, app.get(SigningKeyService).privateKey), expiresAt },
    });
    try {
      const expired = await mine();
      expect(expired.status).toBe(200);
      expect(expired.body).toMatchObject({ status: 'EXPIRED', expiresAt: expiresAt.toISOString() });

      await prisma.certificate.update({ where: { code }, data: { revokedAt: new Date(), revokeReason: 'x' } });
      expect((await mine()).body.status).toBe('REVOKED');
    } finally {
      await prisma.certificate.update({
        where: { code },
        data: { payload: original.payload as object, payloadHash: original.payloadHash, signature: original.signature, expiresAt: original.expiresAt, revokedAt: null, revokeReason: null },
      });
    }
  });

  it('VER-03 payload adulterado no banco: erro interno, nunca o conteúdo adulterado', async () => {
    const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    await prisma.certificate.update({ where: { code }, data: { payload: { ...(original.payload as object), name: 'Outra Pessoa' } } });
    try {
      expect((await mine()).status).toBe(500);
    } finally {
      await prisma.certificate.update({ where: { code }, data: { payload: original.payload as object } });
    }
  });

  it('CERT-04 usuário sem certificado: 404 CERTIFICATE_NOT_FOUND, sem ver o de outro', async () => {
    const res = await mine(emptyCookie);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ status: 404, code: 'CERTIFICATE_NOT_FOUND' });
  });

  it('AUTH-07 sem login: 401', async () => {
    expect((await request(app.getHttpServer()).get('/v1/certificates/mine')).status).toBe(401);
  });
});
