import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { AnalysisService } from '../src/review/analysis.service';
import { CANDIDATE_FILES, FakeCodeSource, llmFailure, nockAi, resetDb, reviewResponse, usage, useCodeSource, waitFor, signupSession } from './support/helpers';

// Cada job leva ~1 s de polling do pg-boss; o fluxo com retries e retomada passa dos 5 s padrão.
vi.setConfig({ testTimeout: 30_000 });

const FINAL_SHA = 'a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f';

describe('T49 análise do código pela IA', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let cookie: string;
  let attemptId: string;
  let userId: string;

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
    useCodeSource(app, new FakeCodeSource(CANDIDATE_FILES));
  });

  afterEach(() => {
    nock.cleanAll();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    nock.enableNetConnect();
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  /** Tentativa em ANALYZING com o desafio fechado, como a T43 a deixa: SHA final, etapas feitas e testes por etapa. */
  async function analyzing({ stepsDone = 3, tryNumber = 1, finalSha = FINAL_SHA as string | null, costMicros = 0 } = {}) {
    const attempt = await prisma.attempt.create({
      data: { userId, track: 'AI_ENGINEER', status: 'ANALYZING', theoryScore: 87, theoryTries: 1, challengeTries: tryNumber, llmCostUsdMicros: costMicros },
    });
    attemptId = attempt.id;
    const run = await prisma.challengeRun.create({
      data: {
        attemptId,
        tryNumber,
        seed: '7f3k-91b2',
        variant: 'a',
        repoOwner: 'anaribeiro',
        repoName: 'skillproof-ai-engineer-7f3k',
        provisionStatus: 'READY',
        stepsDone,
        finalSha,
        closedAt: new Date('2026-12-12T15:34:00Z'),
      },
    });
    for (let step = 1; step <= stepsDone; step++) {
      await prisma.stepSubmission.create({
        data: { challengeRunId: run.id, step, sha: FINAL_SHA, status: 'ACCEPTED', testResults: [{ name: `test_step${step}`, passed: true }] },
      });
    }
    return attempt;
  }

  const enqueue = () => app.get(AnalysisService).enqueue(attemptId);
  const attemptNow = () => prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  const statusIs = (status: string) => async () => ((await attemptNow()).status === status ? attemptNow() : null);
  const getAnalysis = (lang = 'pt-BR') => request(app.getHttpServer()).get('/v1/attempts/current/analysis').set('Cookie', cookie).set('Accept-Language', lang);

  it('REV-01 envia ao ai o código do SHA final, o enunciado, a seed, os testes e os arquivos permitidos', async () => {
    await analyzing();
    let sent: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
    nockAi().post('/v1/review', (body) => ((sent = body), true)).reply(200, reviewResponse());

    await enqueue();
    await waitFor(statusIs('DEFENSE'));

    expect(sent.track).toBe('AI_ENGINEER');
    expect(sent.seed).toBe('7f3k-91b2');
    expect(sent.statement).toContain('assistente de perguntas sobre a política de reembolso');
    expect(sent.rubric.trackCriterion.label).toBe('Avaliação e custo do uso de LLM');
    expect(sent.files.map((f: { path: string }) => f.path)).toEqual(['src/answer.py', 'src/retriever.py', 'tests/test_mine_x.py']);
    expect(sent.files[1].content).toContain('def retrieve');
    expect(sent.allowedPaths).toEqual(expect.arrayContaining(['src/retriever.py', 'src/answer.py', 'tests/test_mine_*.py']));
    expect(sent.testResults).toEqual([
      { step: 1, tests: [{ name: 'test_step1', passed: true }] },
      { step: 2, tests: [{ name: 'test_step2', passed: true }] },
      { step: 3, tests: [{ name: 'test_step3', passed: true }] },
    ]);
  });

  it('REV-04 nota do desafio 60 ou mais move para a defesa, grava a revisão e abre a janela de 24 h', async () => {
    await analyzing({ stepsDone: 3 });
    nockAi().post('/v1/review').reply(200, reviewResponse([5, 6, 3, 4], { omittedFiles: ['data/big.json'], usage: usage(12_000) }));

    await enqueue();
    const attempt = await waitFor(statusIs('DEFENSE'));

    expect(attempt.challengeScore).toBe(78); // 3 etapas x 20 + revisão 18
    expect(attempt.llmCostUsdMicros).toBe(12_000);
    const review = await prisma.codeReview.findFirstOrThrow({ where: { challengeRun: { attemptId } } });
    expect(review).toMatchObject({ score: 18, omittedFiles: ['data/big.json'], model: 'claude-haiku-5-5' });
    expect(review.investigationPoints).toEqual([{ path: 'src/retriever.py', startLine: 40, endLine: 43, topic: 'Limiar fixo descarta perguntas curtas' }]);
    const session = await prisma.defenseSession.findFirstOrThrow({ where: { attemptId } });
    expect(session).toMatchObject({ tryNumber: 1, startedAt: null, totalQuestions: 6 });
    expect(session.startDeadlineAt.getTime() - session.unlockedAt.getTime()).toBe(86_400_000);

    const res = await getAnalysis();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'DONE',
      finalSha: FINAL_SHA,
      result: { testsScore: 60, reviewScore: 18, challengeScore: 78, passed: true, outcome: 'ADVANCED', review: { score: 18, maxScore: 40, summary: 'Separação clara entre busca e geração.' } },
    });
    expect(res.body.result.review.criteria.map((c: { label: string }) => c.label)).toEqual([
      'Corretude e casos de borda',
      'Design e organização',
      'Legibilidade e tratamento de erros',
      'Avaliação e custo do uso de LLM',
    ]);
  });

  it('REV-05 nota abaixo de 60 na 1ª tentativa devolve o desafio; na 2ª reprova a tentativa com carência', async () => {
    await analyzing({ stepsDone: 1 });
    nockAi().post('/v1/review').reply(200, reviewResponse([2, 2, 2, 2]));

    await enqueue();
    const retry = await waitFor(statusIs('CHALLENGE'));

    expect(retry.challengeScore).toBe(28); // 1 etapa x 20 + revisão 8
    expect((await getAnalysis()).body).toMatchObject({ status: 'DONE', result: { challengeScore: 28, passed: false, outcome: 'RETRY_AVAILABLE' } });

    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Bia', email: 'bia@example.com', password: 'correct-horse-9' });
    userId = signup.body.user.id;
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    await analyzing({ stepsDone: 1, tryNumber: 2 });
    nockAi().post('/v1/review').reply(200, reviewResponse([2, 2, 2, 2]));
    await enqueue();
    const failed = await waitFor(statusIs('FAILED'));

    expect(failed.endedAt).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil!.getTime()).toBeGreaterThan(Date.now() + 2 * 86_400_000);
    expect((await getAnalysis()).body.result).toMatchObject({ passed: false, outcome: 'ATTEMPT_FAILED' });
  });

  it('REV-05 sem SHA final não há código para revisar: a nota é só a dos testes e a IA não é chamada', async () => {
    await analyzing({ stepsDone: 0, finalSha: null });

    await enqueue();
    const retry = await waitFor(statusIs('CHALLENGE'));

    expect(retry.challengeScore).toBe(0);
    expect(await prisma.codeReview.count()).toBe(0);
  });

  it('REV-06 a IA falhando 4 vezes (1 + 3 retries) pausa a tentativa com alerta e não reprova; a retomada reenfileira a análise', async () => {
    await analyzing();
    const failing = nockAi().post('/v1/review').times(4).reply(502, llmFailure);

    await enqueue();
    const paused = await waitFor(statusIs('PAUSED'));

    expect(failing.isDone()).toBe(true);
    expect(paused).toMatchObject({ pausedFrom: 'ANALYZING', challengeScore: null, endedAt: null });
    const alerts = await prisma.adminAlert.findMany({ where: { attemptId } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'AI_UNAVAILABLE' });
    expect((await getAnalysis()).body).toMatchObject({ status: 'PAUSED', result: null });

    await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
    const login = await request(app.getHttpServer()).post('/v1/auth/login').send({ email: 'ana@example.com', password: 'correct-horse-9' });
    const admin = (login.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    nockAi().post('/v1/review').reply(200, reviewResponse());
    const resumed = await request(app.getHttpServer()).post(`/v1/admin/attempts/${attemptId}/resume`).set('Cookie', admin);

    expect(resumed.status).toBe(200);
    await waitFor(statusIs('DEFENSE'));
  });

  it('REV-06 teto de custo atingido pausa a tentativa com alerta COST_CEILING, sem chamar a IA nem reprovar', async () => {
    await analyzing({ costMicros: 145_000 });
    const ai = nockAi().post('/v1/review').reply(200, reviewResponse());

    await enqueue();
    const paused = await waitFor(statusIs('PAUSED'));

    expect(ai.isDone()).toBe(false);
    expect(paused).toMatchObject({ pausedFrom: 'ANALYZING', challengeScore: null, llmCostUsdMicros: 145_000 });
    expect((await prisma.adminAlert.findMany({ where: { attemptId } })).map((a) => a.kind)).toEqual(['COST_CEILING']);
  });

  it('REV-06 o custo de uma resposta paga que falhou na validação conta antes do retry e pode estourar o teto', async () => {
    await analyzing();
    // A IA cobrou US$ 0,145 por uma revisão cuja nota não bate com a soma dos critérios: o retry já nasce acima do teto.
    nockAi().post('/v1/review').reply(200, reviewResponse([5, 6, 3, 4], { score: 30, usage: usage(145_000) }));
    const retry = nockAi().post('/v1/review').reply(200, reviewResponse());

    await enqueue();
    const paused = await waitFor(statusIs('PAUSED'));

    expect(paused.llmCostUsdMicros).toBe(145_000);
    expect(retry.isDone()).toBe(false);
    expect((await prisma.adminAlert.findMany({ where: { attemptId } })).map((a) => a.kind)).toEqual(['COST_CEILING']);
    expect(await prisma.codeReview.count()).toBe(0);
  });

  it('REV-06 a falha sem consumo não soma custo e o retry que dá certo grava a revisão', async () => {
    await analyzing();
    nockAi().post('/v1/review').reply(502, llmFailure);
    nockAi().post('/v1/review').reply(200, reviewResponse([5, 6, 3, 4], { usage: usage(30_000) }));

    await enqueue();
    const attempt = await waitFor(statusIs('DEFENSE'));

    expect(attempt.llmCostUsdMicros).toBe(30_000);
  });

  it('REV-04 GET /analysis: 409 antes do desafio fechar e RUNNING enquanto a IA analisa', async () => {
    const attempt = await prisma.attempt.create({ data: { userId, track: 'AI_ENGINEER', status: 'CHALLENGE', theoryScore: 87 } });
    attemptId = attempt.id;
    const early = await getAnalysis();
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ code: 'STAGE_NOT_AVAILABLE', details: { status: 'CHALLENGE' } });

    await resetDb(prisma);
    const signup = await signupSession(app, { name: 'Caio', email: 'caio@example.com', password: 'correct-horse-9' });
    userId = signup.body.user.id;
    cookie = (signup.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    await analyzing();
    expect((await getAnalysis('en')).body).toMatchObject({ status: 'RUNNING', attemptStatus: 'ANALYZING', pausedFrom: null, finalSha: FINAL_SHA, result: null });
  });

  /** O `status` do GET é o da análise; o da tentativa vai em `attemptStatus` e `pausedFrom` (REV-04, REV-05, ATT-10). */
  describe('GET /analysis depois da análise', () => {
    const decided = async (attemptStatus: string, extra: Record<string, unknown> = {}, { tryNumber = 1, stepsDone = 3, reviewScore = 18 } = {}) => {
      const attempt = await analyzing({ tryNumber, stepsDone });
      await prisma.attempt.update({ where: { id: attempt.id }, data: { status: attemptStatus as 'DEFENSE', ...extra } });
      const run = await prisma.challengeRun.findFirstOrThrow({ where: { attemptId: attempt.id } });
      await prisma.codeReview.create({
        data: {
          challengeRunId: run.id,
          score: reviewScore,
          criteria: { summary: 'Resumo', items: [] },
          investigationPoints: [],
          omittedFiles: [],
          model: 'claude-haiku-5-5',
        },
      });
    };

    it.each(['DEFENSE', 'EVALUATING', 'APPROVED', 'FAILED'])('segue DONE com a tentativa em %s, e attemptStatus diz onde ela está', async (status) => {
      await decided(status);

      const res = await getAnalysis();

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'DONE', attemptStatus: status, pausedFrom: null, startedAt: '2026-12-12T15:34:00.000Z', result: { challengeScore: 78, passed: true, outcome: 'ADVANCED' } });
    });

    it('a pausa que veio da defesa não pausa a análise: DONE com attemptStatus PAUSED e pausedFrom DEFENSE', async () => {
      await decided('PAUSED', { pausedFrom: 'DEFENSE' });

      expect((await getAnalysis()).body).toMatchObject({ status: 'DONE', attemptStatus: 'PAUSED', pausedFrom: 'DEFENSE' });
    });

    it('a pausa que veio da própria análise é PAUSED, sem resultado', async () => {
      const attempt = await analyzing();
      await prisma.attempt.update({ where: { id: attempt.id }, data: { status: 'PAUSED', pausedFrom: 'ANALYZING' } });

      expect((await getAnalysis()).body).toMatchObject({ status: 'PAUSED', attemptStatus: 'PAUSED', pausedFrom: 'ANALYZING', result: null });
    });

    it('ATT-06 com o desafio de volta em CHALLENGE, responde DONE com o resultado reprovado da tentativa anterior', async () => {
      await decided('CHALLENGE', {}, { stepsDone: 1, reviewScore: 10 });

      expect((await getAnalysis()).body).toMatchObject({ status: 'DONE', attemptStatus: 'CHALLENGE', result: { challengeScore: 30, passed: false, outcome: 'RETRY_AVAILABLE' } });
    });

    it('revisão gravada fora do formato é dado corrompido: 500 DATA_CORRUPTED, sem expor o conteúdo', async () => {
      await decided('DEFENSE');
      await prisma.codeReview.updateMany({ data: { criteria: [{ segredo: 'conteudo-do-candidato' }] } });

      const res = await getAnalysis();

      expect(res.status).toBe(500);
      expect(res.body).toMatchObject({ status: 500, code: 'DATA_CORRUPTED' });
      expect(JSON.stringify(res.body)).not.toContain('conteudo-do-candidato');
    });
  });
});
