import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { timing } from '../src/config/domain/timing';
import { decryptToken } from '../src/github/token-crypto';
import { resetDb, waitFor, signupSession } from './support/helpers';
import { BASE_SHA_TEMPLATE, CONFIG_COMMIT, encryptedGhToken, mockProvision, tokenKey } from './support/github-mocks';

// Cada job leva ~1 s de polling do pg-boss.
vi.setConfig({ testTimeout: 30_000 });

describe('T37 provisionar o desafio', () => {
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
    const signup = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    userId = signup.body.user.id;
    attemptId = (await prisma.attempt.create({ data: { userId, track: 'AI_ENGINEER', status: 'CHALLENGE', theoryScore: 87, theoryTries: 1 } })).id;
  });

  afterEach(() => {
    nock.cleanAll();
  });

  afterAll(async () => {
    nock.enableNetConnect();
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const connectGithub = () => prisma.githubAccount.create({ data: { userId, githubId: 1n, login: 'ana', tokenEncrypted: encryptedGhToken() } });
  const start = (body: unknown = { acceptTerms: true }) => request(app.getHttpServer()).post('/v1/attempts/current/challenge/start').set('Cookie', cookie).send(body as object);
  const retry = () => request(app.getHttpServer()).post('/v1/attempts/current/challenge/retry-provision').set('Cookie', cookie);
  const run = () => prisma.challengeRun.findFirstOrThrow({ where: { attemptId } });
  const until = (status: string) => waitFor(async () => (await prisma.challengeRun.findFirst({ where: { attemptId, provisionStatus: status } })) ?? false);

  it('CHAL-01 sem GitHub conectado o início é bloqueado e nada é criado', async () => {
    const res = await start();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('GITHUB_NOT_CONNECTED');
    expect(await prisma.challengeRun.count()).toBe(0);
  });

  it('CHAL-01 sem aceitar o termo não inicia (400)', async () => {
    await connectGithub();

    for (const body of [{}, { acceptTerms: false }, { acceptTerms: 'true' }]) {
      const res = await start(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
    expect(await prisma.challengeRun.count()).toBe(0);
  });

  it('CHAL-01 fora da etapa do desafio o início é recusado', async () => {
    await connectGithub();
    await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'THEORY' } });

    const res = await start();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  it('CHAL-02 aceito o termo, responde PROVISIONING e cria um repositório público a partir do template da trilha', async () => {
    await connectGithub();
    const gh = mockProvision();

    const res = await start();
    await until('READY');

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ status: 'PROVISIONING', tryNumber: 1, maxTries: 2, githubLogin: 'ana', deadlineAt: null, repo: null, provisionError: null });
    expect(gh.generateBody).toMatchObject({ private: false });
    expect(gh.repoName).toMatch(/^skillproof-ai-engineer-[0-9a-f]{4}$/);
    const saved = await run();
    expect(saved).toMatchObject({ repoOwner: 'ana', repoName: gh.repoName, repoUrl: `https://github.com/ana/${gh.repoName}` });
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).challengeTries).toBe(1);
  });

  it('CHAL-02 clicar duas vezes não cria dois repositórios', async () => {
    await connectGithub();
    const gh = mockProvision();

    await Promise.all([start(), start()]);
    await until('READY');

    expect(gh.calls.filter((c) => c === 'generate')).toHaveLength(1);
    expect(await prisma.challengeRun.count()).toBe(1);
  });

  it('CHAL-03 grava config e STEPS.md da seed num commit só e guarda o SHA desse commit como base', async () => {
    await connectGithub();
    const gh = mockProvision();

    await start();
    const ready = await until('READY');

    expect(gh.treeBody!.base_tree).toBe('t0');
    const files = Object.fromEntries(gh.treeBody!.tree.map((f) => [f.path, f.content]));
    expect(Object.keys(files).sort()).toEqual(['STEPS.md', 'skillproof.config.json']);
    const config = JSON.parse(files['skillproof.config.json']!);
    expect(config).toMatchObject({ seed: ready.seed, variant: ready.variant, steps: [{ number: 1, allowedFiles: ['src/a.py'] }] });
    expect(config.retrieval.topK).toEqual(expect.any(Number));
    expect(files['STEPS.md']).toBe(`Variante \`${ready.variant}\` · seed \`${ready.seed}\` · topK ${config.retrieval.topK}`);
    expect(gh.commitBody).toMatchObject({ parents: [BASE_SHA_TEMPLATE] });
    // O compare parte do commit de configuração, senão os dois arquivos acima contariam como alterados pelo candidato (CHAL-10).
    expect(ready.baseSha).toBe(CONFIG_COMMIT);
  });

  it('CHAL-04 cria o webhook de push e workflow_run para a API, com segredo próprio guardado cifrado', async () => {
    await connectGithub();
    const gh = mockProvision();

    await start();
    const ready = await until('READY');

    expect(gh.hookBody!.events).toEqual(['push', 'workflow_run']);
    expect(gh.hookBody!.config.url).toMatch(/\/webhooks\/github$/);
    expect(ready.webhookId).toBe(4242n);
    expect(gh.hookBody!.config.secret).toHaveLength(64);
    expect(decryptToken(ready.webhookSecretEnc!, tokenKey())).toBe(gh.hookBody!.config.secret);
  });

  it('CHAL-05 o prazo de 1 h só começa com repositório e webhook prontos, e o servidor o devolve', async () => {
    await connectGithub();
    mockProvision();
    const before = Date.now();

    await start();
    expect((await run()).deadlineAt).toBeNull();
    const ready = await until('READY');

    const expected = timing(process.env.DEMO_MODE === 'true').challengeMs;
    const offset = ready.deadlineAt!.getTime() - before;
    expect(offset).toBeGreaterThanOrEqual(expected);
    expect(offset).toBeLessThan(expected + 20_000);
    expect(await prisma.timelineEvent.count({ where: { attemptId, kind: 'REPO_CREATED' } })).toBe(1);
    // O fim do prazo também é agendado, com a versão gravada na execução (CHAL-17).
    const [job] = await prisma.$queryRaw<{ start_after: Date; data: { version: number } }[]>`select start_after, data from pgboss.job where name = 'deadline.challenge' and data->>'runId' = ${ready.id}`;
    expect(job!.start_after).toEqual(ready.deadlineAt);
    expect(job!.data.version).toBe(ready.deadlineVersion);
  });

  it('CHAL-06 webhook recusado pelo GitHub: sem prazo, com o erro, e "tentar de novo" continua sem recriar o repositório', async () => {
    await connectGithub();
    const first = mockProvision({ webhook: 'invalid' });

    await start();
    const failed = await until('FAILED');

    expect(failed.deadlineAt).toBeNull();
    expect(failed.provisionError).toBe('GITHUB_WEBHOOK_CREATE_FAILED: Validation Failed: url is not reachable');
    expect(failed.repoName).toBe(first.repoName);
    expect(await prisma.adminAlert.count()).toBe(0);

    // O candidato tenta de novo: repositório e commit de configuração já existem, só falta o webhook.
    // Só o webhook é mockado: qualquer outra chamada ao GitHub falharia com "No match" e a provisão não chegaria a READY.
    nock.cleanAll();
    const hooks: string[] = [];
    nock('https://api.github.com')
      .post(`/repos/ana/${first.repoName}/hooks`, () => hooks.push('webhook') > 0)
      .reply(201, { id: 77 });
    const res = await retry();
    const ready = await until('READY');

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ status: 'PROVISIONING', provisionError: null });
    expect(hooks).toEqual(['webhook']);
    expect(ready).toMatchObject({ webhookId: 77n, baseSha: CONFIG_COMMIT, provisionError: null });
    expect(ready.deadlineAt).not.toBeNull();
  });

  it('CHAL-06 GitHub fora do ar esgota os retries e a provisão falha com GITHUB_UNAVAILABLE, sem prazo', async () => {
    await connectGithub();
    nock('https://api.github.com').post('/repos/matheuscostabeber/skillproof-template-ai-engineer/generate').times(4).reply(503, { message: 'Service Unavailable' });

    await start();
    const failed = await until('FAILED');

    expect(failed.provisionError).toBe('GITHUB_UNAVAILABLE: Service Unavailable');
    expect(failed.deadlineAt).toBeNull();
    expect(failed.repoName).toBeNull();
  });

  it('CHAL-02 a branch do repo novo ainda não existe (404): o job é repetido e a provisão termina READY, sem pausar a tentativa', async () => {
    await connectGithub();
    const capture = mockProvision({ branchMisses: 2 });

    await start();
    const ready = await until('READY');

    expect(ready.baseSha).toBe(CONFIG_COMMIT);
    expect(capture.calls.filter((c) => c === 'generate')).toHaveLength(1);
    expect(await prisma.adminAlert.count()).toBe(0);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe('CHALLENGE');
  });

  it('CHAL-06 a branch nunca aparece: esgota os retries, a provisão falha com o erro, sem prazo e sem pausar a tentativa', async () => {
    await connectGithub();
    mockProvision({ branchMisses: 4 });

    await start();
    const failed = await until('FAILED');

    expect(failed.provisionError).toBe('GITHUB_UNAVAILABLE: Branch not found');
    expect(failed.deadlineAt).toBeNull();
    expect(await prisma.adminAlert.count()).toBe(0);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).status).toBe('CHALLENGE');
  });

  describe('PUBLIC_API_URL em localhost (dev sem túnel)', () => {
    const original = process.env.PUBLIC_API_URL;

    beforeAll(async () => {
      await app.close();
      process.env.PUBLIC_API_URL = 'http://localhost:3001';
      app = await createApp();
      await app.init();
    });

    afterAll(async () => {
      await app.close();
      process.env.PUBLIC_API_URL = original;
      app = await createApp();
      await app.init();
    });

    it('CHAL-04 CHAL-21 não tenta criar o webhook, que o GitHub recusaria, e a provisão termina READY', async () => {
      await connectGithub();
      const capture = mockProvision();

      await start();
      const ready = await until('READY');

      expect(capture.calls).not.toContain('webhook');
      expect(ready.webhookId).toBeNull();
      expect(ready.deadlineAt).not.toBeNull();
    });
  });

  it('CHAL-06 "tentar de novo" só vale com a provisão falha', async () => {
    await connectGithub();
    mockProvision();
    await start();
    await until('READY');

    const res = await retry();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  describe('T43 refazer o desafio', () => {
    const firstRun = () =>
      prisma.challengeRun.create({
        data: { attemptId, tryNumber: 1, seed: 'aaaa-1111', variant: 'a', repoOwner: 'ana', repoName: 'skillproof-ai-engineer-aaaa', repoUrl: 'https://github.com/ana/skillproof-ai-engineer-aaaa', provisionStatus: 'READY', closedAt: new Date(), finalSha: 'f'.repeat(40), stepsDone: 1 },
      });

    it('CHAL-19 depois da 1ª reprovação, o início cria a 2ª tentativa com seed e repositório novos, sem tocar na anterior', async () => {
      await connectGithub();
      const before = await firstRun();
      await prisma.attempt.update({ where: { id: attemptId }, data: { challengeTries: 1, challengeScore: 40 } });
      const gh = mockProvision();

      const res = await start();
      const second = await waitFor(async () => (await prisma.challengeRun.findFirst({ where: { attemptId, tryNumber: 2, provisionStatus: 'READY' } })) ?? false);

      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ status: 'PROVISIONING', tryNumber: 2, repo: null, closed: null, steps: expect.any(Array) });
      expect(second.seed).not.toBe(before.seed);
      expect(second.repoName).toBe(gh.repoName);
      expect(second.repoName).not.toBe(before.repoName);
      expect(second.baseSha).toBe(CONFIG_COMMIT);
      expect(second).toMatchObject({ stepsDone: 0, currentStep: 1, closedAt: null });
      expect(await prisma.challengeRun.findUniqueOrThrow({ where: { id: before.id } })).toMatchObject({ seed: 'aaaa-1111', repoName: 'skillproof-ai-engineer-aaaa', stepsDone: 1, finalSha: 'f'.repeat(40) });
      expect((await prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } })).challengeTries).toBe(2);
    });

    it('CHAL-19 clicar duas vezes na refação não cria dois repositórios', async () => {
      await connectGithub();
      await firstRun();
      mockProvision();

      await Promise.all([start(), start()]);
      await waitFor(async () => (await prisma.challengeRun.findFirst({ where: { attemptId, tryNumber: 2, provisionStatus: 'READY' } })) ?? false);

      expect(await prisma.challengeRun.count({ where: { attemptId } })).toBe(2);
    });

    it('CHAL-19 sem a análise liberar a refação (ainda ANALYZING) ou com o desafio ainda aberto, não cria tentativa nova', async () => {
      await connectGithub();
      await firstRun();
      await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'ANALYZING' } });
      expect((await start()).body.code).toBe('INVALID_TRANSITION');

      await prisma.attempt.update({ where: { id: attemptId }, data: { status: 'CHALLENGE' } });
      await prisma.challengeRun.updateMany({ where: { attemptId }, data: { closedAt: null } });
      expect((await start()).body).toMatchObject({ status: 'IN_PROGRESS', tryNumber: 1 });
      expect(await prisma.challengeRun.count({ where: { attemptId } })).toBe(1);
    });

    it('CHAL-19 a 2ª tentativa fechada não abre uma 3ª: o máximo é de duas', async () => {
      await connectGithub();
      await firstRun();
      await prisma.challengeRun.create({ data: { attemptId, tryNumber: 2, seed: 'bbbb-2222', variant: 'a', provisionStatus: 'READY', closedAt: new Date() } });

      const res = await start();

      expect(res.body.tryNumber).toBe(2);
      expect(await prisma.challengeRun.count({ where: { attemptId } })).toBe(2);
    });
  });
});
