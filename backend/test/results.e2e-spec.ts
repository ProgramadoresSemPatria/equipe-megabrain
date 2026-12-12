import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { JobsService } from '../src/jobs/jobs.service';
import { DEFENSE_EVALUATE_QUEUE, RESULTS_FINALIZE_QUEUE } from '../src/jobs/queues';
import { CANDIDATE_FILES, FakeCodeSource, evaluateResponse, nockAi, resetDb, seedDefense, storedEvaluation, turn, useCodeSource, waitFor, signupSession } from './support/helpers';

vi.setConfig({ testTimeout: 60_000 });

describe('T53 resultado final', () => {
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

  const result = (lang = 'pt-BR') => request(app.getHttpServer()).get('/v1/attempts/current/result').set('Cookie', cookie).set('Accept-Language', lang);
  const attemptNow = () => prisma.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  const ended = async () => {
    const a = await attemptNow();
    return a.status === 'APPROVED' || a.status === 'FAILED' ? a : null;
  };

  /** Defesa avaliada e aprovada (nota `defense`); a tentativa espera o `results.finalize`. */
  async function evaluated({ theory = 87, challenge = 78, defense = 86 } = {}) {
    const seeded = await seedDefense(prisma, userId, {
      attempt: { status: 'EVALUATING', theoryScore: theory, challengeScore: challenge, defenseScore: defense, defenseTries: 1 },
      defense: {
        startedAt: new Date(Date.now() - 600_000),
        finishedAt: new Date(),
        totalQuestions: 3,
        currentIndex: 3,
        turns: [turn(1, 'answered'), turn(2, 'answered'), turn(3, 'answered')],
        score: defense,
        evaluation: storedEvaluation(),
      },
    });
    attemptId = seeded.attempt.id;
    return seeded;
  }
  const finalize = () => app.get(JobsService).send(RESULTS_FINALIZE_QUEUE, { attemptId });

  it('RES-02 defesa aprovada, nota final 70 ou mais e nenhuma etapa abaixo de 60: a tentativa é aprovada', async () => {
    const seeded = await seedDefense(prisma, userId, {
      attempt: { status: 'EVALUATING', theoryScore: 87, challengeScore: 78, defenseTries: 1 },
      defense: { startedAt: new Date(Date.now() - 600_000), totalQuestions: 3, currentIndex: 3, turns: [turn(1, 'answered'), turn(2, 'answered'), turn(3, 'expired')] },
    });
    attemptId = seeded.attempt.id;
    nockAi().post('/v1/defense/evaluate').reply(200, evaluateResponse());
    await app.get(JobsService).send(DEFENSE_EVALUATE_QUEUE, { attemptId, sessionId: seeded.session.id });

    const attempt = await waitFor(ended);

    expect(attempt).toMatchObject({ status: 'APPROVED', finalScore: 83, defenseScore: 86 });
    expect(attempt.endedAt).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil).toBeNull();
  });

  it('RES-03 nota final abaixo de 70 reprova a tentativa e inicia a carência', async () => {
    await evaluated({ theory: 62, challenge: 65, defense: 62 }); // (2x62 + 4x65 + 4x62) / 10 = 63,2
    await finalize();

    const attempt = await waitFor(ended);

    expect(attempt).toMatchObject({ status: 'FAILED', finalScore: 63 });
    const cooldown = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).cooldownUntil!;
    expect(cooldown.getTime() - attempt.endedAt!.getTime()).toBe(259_200_000);
    const res = await result();
    expect(res.body).toMatchObject({ status: 'FAILED', failureReason: 'FINAL_BELOW_MINIMUM', failedStage: null, finalScore: 63, cooldownUntil: cooldown.toISOString() });
  });

  it('avaliação da defesa gravada em formato inválido responde 500 DATA_CORRUPTED, sem vazar o conteúdo', async () => {
    const { session } = await evaluated();
    await prisma.defenseSession.update({ where: { id: session.id }, data: { evaluation: { score: 'x', segredo: 'conteudo-gravado' } } });

    const res = await result();

    expect(res.status).toBe(500);
    expect(res.body.code).toBe('DATA_CORRUPTED');
    expect(JSON.stringify(res.body)).not.toContain('conteudo-gravado');
  });

  it('RES-04 mostra a nota de cada etapa, a nota final e as notas por critério', async () => {
    await evaluated();
    await finalize();
    await waitFor(ended);

    const res = await result();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      attemptId,
      track: 'AI_ENGINEER',
      status: 'APPROVED',
      failureReason: null,
      failedStage: null,
      stages: [
        { stage: 'THEORY', score: 87, weight: 0.2, points: 17.4 },
        { stage: 'CHALLENGE', score: 78, weight: 0.4, points: 31.2 },
        { stage: 'DEFENSE', score: 86, weight: 0.4, points: 34.4 },
      ],
      finalScore: 83,
      thresholds: { stageMinimum: 60, finalMinimum: 70 },
      cooldownUntil: null,
    });
    // A emissão é um job à parte (T54): o resumo do certificado aparece quando ele termina.
    const issued = await waitFor(async () => (await result()).body.certificate);
    expect(issued).toMatchObject({ track: 'AI_ENGINEER', status: 'VALID', finalScore: 83 });
    expect(res.body.review).toMatchObject({ score: 18, maxScore: 40, summary: 'Separação clara entre busca e geração.' });
    expect(res.body.review.criteria.map((c: { label: string; score: number }) => [c.label, c.score])).toEqual([
      ['Critério CORRECTNESS', 5],
      ['Critério DESIGN', 6],
      ['Critério READABILITY', 3],
      ['Critério TRACK_SPECIFIC', 4],
    ]);
    expect(res.body.defense.score).toBe(86);
    expect(res.body.defense.criteria.map((c: { id: string; score: number; maxScore: number }) => [c.id, c.score, c.maxScore])).toEqual([
      ['CODE_UNDERSTANDING', 23, 25],
      ['DECISION_JUSTIFICATION', 21, 25],
      ['CONCEPT_MASTERY', 17, 20],
      ['PROBLEM_IDENTIFICATION', 13, 15],
      ['IMPROVEMENT_PROPOSALS', 12, 15],
    ]);
    expect((await result('en')).body.review.criteria[0].label).toBe('Criterion CORRECTNESS');
  });

  it('RES-04 tentativa reprovada duas vezes na mesma etapa mostra a etapa e deixa o resto sem nota', async () => {
    const attempt = await prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'FAILED', theoryScore: 47, theoryTries: 2, endedAt: new Date() } });
    attemptId = attempt.id;
    await prisma.user.update({ where: { id: userId }, data: { cooldownUntil: new Date('2026-12-15T14:40:00Z') } });

    const res = await result();

    expect(res.body).toMatchObject({
      status: 'FAILED',
      failureReason: 'STAGE_FAILED_TWICE',
      failedStage: 'THEORY',
      stages: [
        { stage: 'THEORY', score: 47, points: null },
        { stage: 'CHALLENGE', score: null, points: null },
        { stage: 'DEFENSE', score: null, points: null },
      ],
      finalScore: null,
      review: null,
      defense: null,
      cooldownUntil: '2026-12-15T14:40:00.000Z',
    });
  });

  it('RES-04 sem resultado definido o status é PENDING; sem tentativa, 404', async () => {
    expect((await result()).status).toBe(404);
    await seedDefense(prisma, userId);

    const res = await result();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'PENDING', finalScore: null, failureReason: null, cooldownUntil: null, defense: null, review: { score: 18 } });
  });

  it('RES-04 PENDING traz o estado real da tentativa para o web decidir entre calcular e redirecionar', async () => {
    await seedDefense(prisma, userId);
    expect((await result()).body).toMatchObject({ status: 'PENDING', attemptStatus: 'DEFENSE', pausedFrom: null });

    await prisma.attempt.updateMany({ where: { userId }, data: { status: 'EVALUATING' } });
    expect((await result()).body).toMatchObject({ status: 'PENDING', attemptStatus: 'EVALUATING' });

    await prisma.attempt.updateMany({ where: { userId }, data: { status: 'PAUSED', pausedFrom: 'EVALUATING' } });
    expect((await result()).body).toMatchObject({ status: 'PENDING', attemptStatus: 'PAUSED', pausedFrom: 'EVALUATING' });
  });

  it('RES-04 tentativa sem revisão nem defesa (ainda na teoria) segue PENDING com o estado dela', async () => {
    await prisma.attempt.create({ data: { userId, track: 'AI_ENGINEER', status: 'THEORY' } });

    expect((await result()).body).toMatchObject({ status: 'PENDING', attemptStatus: 'THEORY', review: null, defense: null, finalScore: null });
  });

  it('RES-04 revisão gravada fora do formato é dado corrompido: 500 DATA_CORRUPTED, sem expor o conteúdo', async () => {
    await seedDefense(prisma, userId);
    await prisma.codeReview.updateMany({ data: { criteria: [{ segredo: 'conteudo-do-candidato' }] } });

    const res = await result();

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ status: 500, code: 'DATA_CORRUPTED' });
    expect(JSON.stringify(res.body)).not.toContain('conteudo-do-candidato');
  });

  it('INT-03 sinais de integridade não alteram notas nem o resultado', async () => {
    await evaluated();
    await prisma.attempt.update({ where: { id: attemptId }, data: { hasIntegritySignals: true } });
    for (const kind of ['TAB_SWITCH', 'WINDOW_BLUR', 'PASTE_ATTEMPT', 'COPY_ATTEMPT', 'QUICK_ANSWER_AFTER_RETURN'] as const) {
      await prisma.integritySignal.create({ data: { attemptId, kind, stage: kind === 'PASTE_ATTEMPT' ? 'DEFENSE' : 'THEORY' } });
    }
    await finalize();

    const attempt = await waitFor(ended);

    expect(attempt).toMatchObject({ status: 'APPROVED', finalScore: 83, theoryScore: 87, challengeScore: 78, defenseScore: 86, hasIntegritySignals: true });
    expect((await result()).body).toMatchObject({ status: 'APPROVED', finalScore: 83 });
  });
});
