import { createPublicKey, verify } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { canonicalize, CODE_PATTERN, hashPayload } from '../src/certificates/domain/signing';
import { IssueService } from '../src/certificates/issue.service';
import { createApp } from '../src/create-app';
import { JobsService } from '../src/jobs/jobs.service';
import { RESULTS_FINALIZE_QUEUE } from '../src/jobs/queues';
import { FINAL_SHA, resetDb, seedDefense, storedEvaluation, turn, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 60_000 });

describe('T54 emissão do certificado', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let userId: string;
  let attemptId: string;

  beforeAll(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Ana Ribeiro', email: 'ana@example.com', password: 'correct-horse-9' });
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    userId = signup.body.user.id;
  });

  afterEach(() => nock.cleanAll());

  afterAll(async () => {
    nock.enableNetConnect();
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  /** Defesa avaliada e a tentativa esperando o `results.finalize`. */
  async function evaluated({ theory = 87, challenge = 78, defense = 86 } = {}) {
    const seeded = await seedDefense(prisma, userId, {
      attempt: { status: 'EVALUATING', theoryScore: theory, challengeScore: challenge, defenseScore: defense, defenseTries: 1 },
      defense: { startedAt: new Date(Date.now() - 600_000), finishedAt: new Date(), totalQuestions: 3, currentIndex: 3, turns: [turn(1, 'answered'), turn(2, 'answered'), turn(3, 'answered')], score: defense, evaluation: storedEvaluation() },
    });
    attemptId = seeded.attempt.id;
  }
  const finalize = () => app.get(JobsService).send(RESULTS_FINALIZE_QUEUE, { attemptId });
  const certificate = () => prisma.certificate.findUnique({ where: { attemptId } });
  const issuedCertificate = () => waitFor(certificate);

  it('CERT-01 a aprovação emite um certificado com código não sequencial, válido por 2 anos, um só por tentativa', async () => {
    await evaluated();
    await finalize();

    const cert = await issuedCertificate();

    expect(cert.code).toMatch(CODE_PATTERN);
    expect(cert.expiresAt.toISOString()).toBe(new Date(Date.UTC(cert.issuedAt.getUTCFullYear() + 2, cert.issuedAt.getUTCMonth(), cert.issuedAt.getUTCDate(), cert.issuedAt.getUTCHours(), cert.issuedAt.getUTCMinutes(), cert.issuedAt.getUTCSeconds(), cert.issuedAt.getUTCMilliseconds())).toISOString());
    // Reenviar o job não emite outro certificado nem muda o código.
    await app.get(IssueService).issue({ attemptId });
    await app.get(JobsService).send(RESULTS_FINALIZE_QUEUE, { attemptId });
    expect(await prisma.certificate.count({ where: { attemptId } })).toBe(1);
    expect((await certificate())!.code).toBe(cert.code);
    expect(await prisma.timelineEvent.count({ where: { attemptId, kind: 'CERT_ISSUED' } })).toBe(1);
    const res = await request(app.getHttpServer()).get('/v1/attempts/current/result').set('Cookie', cookie);
    expect(res.body.certificate).toMatchObject({ code: cert.code, track: 'AI_ENGINEER', status: 'VALID', finalScore: 83, verifyUrl: `http://localhost:3000/verify/${cert.code}` });
  });

  it('CERT-01 tentativa reprovada não gera certificado', async () => {
    await evaluated({ theory: 62, challenge: 65, defense: 62 });
    await finalize();
    await waitFor(async () => (await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status === 'FAILED');

    await app.get(IssueService).issue({ attemptId });

    expect(await certificate()).toBeNull();
  });

  it('CERT-02 a assinatura Ed25519 cobre o payload canônico e deixa de valer se ele mudar', async () => {
    await evaluated();
    await finalize();
    const cert = await issuedCertificate();
    const jwk = (await request(app.getHttpServer()).get('/.well-known/skillproof-signing-key')).body;
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });

    const payload = cert.payload as Record<string, unknown>;

    expect(payload).toEqual({
      code: cert.code,
      name: 'Ana Ribeiro',
      track: 'AI_ENGINEER',
      scores: { theory: 87, challenge: 78, defense: 86, final: 83 },
      issuedAt: cert.issuedAt.toISOString(),
      expiresAt: cert.expiresAt.toISOString(),
      repoUrl: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
      finalSha: FINAL_SHA,
    });
    expect(cert.payloadHash).toBe(hashPayload(canonicalize(payload as never)));
    expect(cert.keyId).toBe(jwk.kid);
    const signature = Buffer.from(cert.signature, 'base64url');
    expect(verify(null, Buffer.from(canonicalize(payload as never)), publicKey, signature)).toBe(true);
    expect(verify(null, Buffer.from(canonicalize({ ...payload, name: 'Outra Pessoa' } as never)), publicKey, signature)).toBe(false);
  });

  it('CERT-03 a chave pública está numa URL fixa e pública, sem a chave privada', async () => {
    const res = await request(app.getHttpServer()).get('/.well-known/skillproof-signing-key');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/jwk+json');
    expect(res.body).toMatchObject({ kty: 'OKP', crv: 'Ed25519', kid: 'skp-test', alg: 'EdDSA', use: 'sig' });
    expect(res.body.d).toBeUndefined();
  });

  it('CERT-05 a emissão trava a role do usuário e outra role fica barrada mesmo com o certificado revogado', async () => {
    await evaluated();
    await finalize();
    const cert = await issuedCertificate();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).certifiedTrack).toBe('AI_ENGINEER');
    await prisma.certificate.update({ where: { id: cert.id }, data: { revokedAt: new Date(), revokeReason: 'teste' } });

    const other = await request(app.getHttpServer()).post('/v1/attempts').set('Cookie', cookie).send({ track: 'FULL_STACK' });

    expect(other.status).toBe(409);
    expect(other.body).toMatchObject({ code: 'ALREADY_CERTIFIED', details: { track: 'AI_ENGINEER' } });
  });
});
