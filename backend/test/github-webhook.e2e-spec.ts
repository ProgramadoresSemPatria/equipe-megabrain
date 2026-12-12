import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';
import { encryptToken } from '../src/github/token-crypto';
import { resetDb } from './support/helpers';
import { tokenKey } from './support/github-mocks';

const SECRET = 'segredo-do-repo';
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

function push(sha: string, overrides: Record<string, unknown> = {}) {
  return {
    ref: 'refs/heads/main',
    after: sha,
    forced: false,
    head_commit: { timestamp: '2020-01-01T00:00:00Z' },
    repository: { full_name: 'ana/skillproof-ai-engineer-7f3a', default_branch: 'main' },
    ...overrides,
  };
}

describe('T38 webhook de push', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let runId: string;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDb(prisma);
    const user = await prisma.user.create({ data: { name: 'Ana', email: 'ana-hook@example.com', passwordHash: 'x' } });
    const attempt = await prisma.attempt.create({ data: { userId: user.id, track: 'AI_ENGINEER', status: 'CHALLENGE', challengeTries: 1 } });
    runId = (
      await prisma.challengeRun.create({
        data: {
          attemptId: attempt.id,
          tryNumber: 1,
          seed: '7f3a-91b2',
          variant: 'a',
          repoOwner: 'ana',
          repoName: 'skillproof-ai-engineer-7f3a',
          provisionStatus: 'READY',
          webhookId: 4242n,
          webhookSecretEnc: encryptToken(SECRET, tokenKey()),
          deadlineAt: new Date(Date.now() + 3_600_000),
        },
      })
    ).id;
  });

  afterAll(async () => {
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  function send(event: string, payload: unknown, { secret = SECRET, signature }: { secret?: string; signature?: string } = {}) {
    const body = JSON.stringify(payload);
    return request(app.getHttpServer())
      .post('/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', event)
      .set('X-GitHub-Delivery', 'd-1')
      .set('X-Hub-Signature-256', signature ?? `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`)
      .send(body);
  }
  const pushes = () => prisma.push.findMany({ where: { challengeRunId: runId }, orderBy: { receivedAt: 'asc' } });

  it('CHAL-08 assinatura HMAC inválida: 401 e nada gravado', async () => {
    for (const res of [await send('push', push(SHA_A), { secret: 'outro' }), await send('push', push(SHA_A), { signature: 'sha256=abc' })]) {
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    }
    expect(await pushes()).toHaveLength(0);
  });

  it('CHAL-08 repositório que não é de nenhum desafio recebe o mesmo 401', async () => {
    const res = await send('push', push(SHA_A, { repository: { full_name: 'ana/outro-repo', default_branch: 'main' } }));

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('CHAL-08 push na branch padrão grava o SHA com o horário do servidor, não o do payload', async () => {
    const before = Date.now();
    const res = await send('push', push(SHA_A));

    expect(res.status).toBe(202);
    const [saved, ...rest] = await pushes();
    expect(rest).toHaveLength(0);
    expect(saved).toMatchObject({ sha: SHA_A, afterDeadline: false });
    expect(saved!.receivedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(saved!.receivedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('CHAL-08 push em outra branch, ping e eventos que não são de push são aceitos e não gravam nada', async () => {
    expect((await send('push', push(SHA_A, { ref: 'refs/heads/outra' }))).status).toBe(202);
    expect((await send('ping', { zen: 'ok', repository: push(SHA_A).repository })).status).toBe(202);
    expect((await send('issues', push(SHA_A))).status).toBe(202);

    expect(await pushes()).toHaveLength(0);
  });

  it('CHAL-08 a reentrega do mesmo push não cria um segundo registro nem muda o horário', async () => {
    await send('push', push(SHA_A));
    const [first] = await pushes();
    await send('push', push(SHA_A));

    const all = await pushes();
    expect(all).toHaveLength(1);
    expect(all[0]!.receivedAt).toEqual(first!.receivedAt);
  });

  it('CHAL-16 push depois do prazo é registrado e marcado como fora do prazo', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { deadlineAt: new Date(Date.now() - 1_000) } });

    const res = await send('push', push(SHA_B));

    expect(res.status).toBe(202);
    expect(await pushes()).toMatchObject([{ sha: SHA_B, afterDeadline: true }]);
  });

  it('CHAL-16 push depois de o desafio ser encerrado também fica fora do prazo', async () => {
    await prisma.challengeRun.update({ where: { id: runId }, data: { closedAt: new Date() } });

    await send('push', push(SHA_B));

    expect(await pushes()).toMatchObject([{ sha: SHA_B, afterDeadline: true }]);
  });

  it('CHAL-22 force-push depois de uma etapa concluída registra o push e não muda a etapa já avaliada', async () => {
    await prisma.stepSubmission.create({ data: { challengeRunId: runId, step: 1, sha: SHA_A, status: 'ACCEPTED', decidedAt: new Date(), testResults: [{ name: 't1', passed: true }] } });
    await prisma.challengeRun.update({ where: { id: runId }, data: { stepsDone: 1, currentStep: 2 } });

    const res = await send('push', push(SHA_B, { forced: true }));

    expect(res.status).toBe(202);
    expect(await pushes()).toMatchObject([{ sha: SHA_B }]);
    expect(await prisma.stepSubmission.findFirstOrThrow({ where: { challengeRunId: runId } })).toMatchObject({ step: 1, sha: SHA_A, status: 'ACCEPTED' });
    expect(await prisma.challengeRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ stepsDone: 1, currentStep: 2 });
  });
});
