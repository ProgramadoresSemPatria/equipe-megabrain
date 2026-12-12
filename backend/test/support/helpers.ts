import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { getStorageToken } from '@nestjs/throttler';
import nock from 'nock';
import request from 'supertest';
import { vi } from 'vitest';
import { CHALLENGE_CODE_SOURCE, type ChallengeCodeSource, type RepoRef } from '../../src/review/challenge-code-source';

export const AI_URL = 'http://ai.test';

export async function waitFor<T>(read: () => Promise<T | null | false | undefined>, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('timeout esperando o job');
}

/** Apaga tudo o que os specs de fluxo criam, filhos antes dos pais. */
export async function resetDb(prisma: PrismaClient) {
  await prisma.timelineEvent.deleteMany();
  await prisma.integritySignal.deleteMany();
  await prisma.adminAlert.deleteMany();
  await prisma.certificate.deleteMany();
  await prisma.codeReview.deleteMany();
  await prisma.stepSubmission.deleteMany();
  await prisma.push.deleteMany();
  await prisma.challengeRun.deleteMany();
  await prisma.defenseSession.deleteMany();
  await prisma.theorySession.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.attempt.deleteMany();
  await prisma.githubAccount.deleteMany();
  await prisma.user.deleteMany();
}

export function usage(costUsdMicros = 1_000) {
  return { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0, costUsdMicros, model: 'claude-haiku-5-5' };
}

export const llmFailure = { type: 'about:blank', title: 'Anthropic API unavailable', status: 502, code: 'LLM_UNAVAILABLE' };

const cite = [{ path: 'src/retriever.py', startLine: 1, endLine: 5 }];

/** Resposta do `/v1/review` com os 4 critérios; a nota é a soma, como o `ai` calcula. */
export function reviewResponse(scores: [number, number, number, number] = [5, 6, 3, 4], overrides: Record<string, unknown> = {}) {
  const ids = ['CORRECTNESS', 'DESIGN', 'READABILITY', 'TRACK_SPECIFIC'];
  return {
    criteria: ids.map((id, i) => ({ id, score: scores[i], maxScore: 10, justification: `Justificativa de ${id}`, citations: cite })),
    score: scores.reduce((a, b) => a + b, 0),
    summary: 'Separação clara entre busca e geração.',
    investigationPoints: [{ path: 'src/retriever.py', startLine: 40, endLine: 43, topic: 'Limiar fixo descarta perguntas curtas' }],
    omittedFiles: [],
    usage: usage(),
    ...overrides,
  };
}

/** Repositório em memória que a T36 substituirá pelo Octokit: `ChallengeCodeSource` simulado. */
export class FakeCodeSource implements ChallengeCodeSource {
  readonly reads: string[] = [];
  constructor(private readonly files: Record<string, string>) {}
  listFiles() {
    return Promise.resolve(Object.entries(this.files).map(([path, content]) => ({ path, size: Buffer.byteLength(content) })));
  }
  readFile(_ref: RepoRef, path: string) {
    this.reads.push(path);
    return Promise.resolve(this.files[path]!);
  }
}

export const CANDIDATE_FILES = {
  'src/retriever.py': 'def retrieve(query, k=4):\n    return []\n',
  'src/answer.py': 'def answer(query):\n    return ""\n',
  'tests/test_mine_x.py': 'def test_x():\n    assert True\n',
  'uv.lock': 'lock',
  'data/docs.json': '[]',
  '.github/workflows/grade.yml': 'name: grade',
};

/** Aponta a porta `ChallengeCodeSource` do app para o repositório simulado. */
export function useCodeSource(app: INestApplication, source: ChallengeCodeSource) {
  const real = app.get<ChallengeCodeSource>(CHALLENGE_CODE_SOURCE);
  vi.spyOn(real, 'listFiles').mockImplementation((ref) => source.listFiles(ref));
  vi.spyOn(real, 'readFile').mockImplementation((ref, path) => source.readFile(ref, path));
}

export function nockAi() {
  return nock(AI_URL);
}

export const FINAL_SHA = 'a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f';

export const questionResponse = (index: number, costUsdMicros = 1_000) => ({
  question: `Pergunta ${index} sobre o código?`,
  anchor: { path: 'src/retriever.py', startLine: 40, endLine: 43, snippet: 'def retrieve(query, k=4):' },
  usage: usage(costUsdMicros),
});

/**
 * Tentativa na defesa, como a T49 a deixa: desafio fechado com SHA final, revisão gravada e a 1ª janela
 * de 24 h aberta (`startedAt: null`). `defense` ajusta a sessão; `attempt` ajusta a tentativa.
 */
export async function seedDefense(
  prisma: PrismaClient,
  userId: string,
  opts: { attempt?: Record<string, unknown>; defense?: Record<string, unknown>; omittedFiles?: string[] } = {},
) {
  const now = Date.now();
  const attempt = await prisma.attempt.create({
    data: {
      userId,
      track: 'AI_ENGINEER',
      status: 'DEFENSE',
      theoryScore: 87,
      challengeScore: 78,
      theoryTries: 1,
      challengeTries: 1,
      ...opts.attempt,
    },
  });
  const run = await prisma.challengeRun.create({
    data: {
      attemptId: attempt.id,
      tryNumber: 1,
      seed: '7f3k-91b2',
      variant: 'a',
      repoOwner: 'anaribeiro',
      repoName: 'skillproof-ai-engineer-7f3k',
      repoUrl: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
      provisionStatus: 'READY',
      stepsDone: 3,
      finalSha: FINAL_SHA,
      closedAt: new Date(now - 120_000),
    },
  });
  await prisma.codeReview.create({
    data: {
      challengeRunId: run.id,
      score: 18,
      criteria: {
        summary: 'Separação clara entre busca e geração.',
        items: ['CORRECTNESS', 'DESIGN', 'READABILITY', 'TRACK_SPECIFIC'].map((id, i) => ({
          id,
          label: { pt: `Critério ${id}`, en: `Criterion ${id}` },
          score: [5, 6, 3, 4][i],
          maxScore: 10,
          justification: `Justificativa de ${id}`,
          citations: [{ path: 'src/retriever.py', startLine: 1, endLine: 5 }],
        })),
      },
      investigationPoints: [{ path: 'src/retriever.py', startLine: 40, endLine: 43, topic: 'Limiar fixo' }],
      omittedFiles: opts.omittedFiles ?? [],
      model: 'claude-haiku-5-5',
    },
  });
  const session = await prisma.defenseSession.create({
    data: {
      attemptId: attempt.id,
      tryNumber: 1,
      unlockedAt: new Date(now - 60_000),
      startDeadlineAt: new Date(now - 60_000 + 86_400_000),
      totalQuestions: 6,
      turns: [],
      ...opts.defense,
    },
  });
  return { attempt, run, session };
}

export function evaluateResponse(scores: [number, number, number, number, number] = [23, 21, 17, 13, 12], overrides: Record<string, unknown> = {}) {
  const ids = ['CODE_UNDERSTANDING', 'DECISION_JUSTIFICATION', 'CONCEPT_MASTERY', 'PROBLEM_IDENTIFICATION', 'IMPROVEMENT_PROPOSALS'];
  const max = [25, 25, 20, 15, 15];
  return {
    criteria: ids.map((id, i) => ({ id, score: scores[i], maxScore: max[i], justification: `Justificativa ${id}`, quotes: [{ turnIndex: 1, text: `trecho ${id}` }] })),
    score: scores.reduce((a, b) => a + b, 0),
    turnAssessments: [{ turnIndex: 1, assessment: 'Justificou com experimento próprio.' }],
    usage: usage(5_000),
    ...overrides,
  };
}

/** Pergunta já feita à sessão: `answered`, `expired` ou `open` (a IA gerou e o candidato ainda não respondeu). */
export function turn(index: number, state: 'answered' | 'expired' | 'open', answer = `Resposta ${index}`) {
  return {
    index,
    question: `Pergunta ${index} sobre o código?`,
    anchor: { path: 'src/retriever.py', startLine: 40, endLine: 43, snippet: 'def retrieve(query, k=4):' },
    answer: state === 'answered' ? answer : '',
    answeredAt: state === 'answered' ? new Date().toISOString() : null,
    expired: state === 'expired',
    locale: 'pt',
  };
}

/** `DefenseSession.evaluation` como o job grava: critérios com rótulo nos dois idiomas. */
export function storedEvaluation(scores: [number, number, number, number, number] = [23, 21, 17, 13, 12]) {
  const r = evaluateResponse(scores);
  return {
    score: r.score,
    criteria: r.criteria.map((c) => ({ ...c, label: { pt: `Critério ${c.id}`, en: `Criterion ${c.id}` } })),
    turnAssessments: r.turnAssessments,
  };
}

/**
 * Cria a conta e entra: o signup não abre sessão (AUTH-01), então os specs de fluxo fazem signup + login.
 * Devolve a resposta do login (cookies de sessão e `Me`), o mesmo que o signup devolvia antes.
 * Zera o contador do rate limit por IP (ISSUE-70) antes do login, para o login de preparação do teste
 * não somar com os dos testes seguintes e causar 429.
 */
export async function signupSession(app: INestApplication, body: { name: string; email: string; password: string }) {
  const server = app.getHttpServer();
  const created = await request(server).post('/v1/auth/signup').send(body);
  if (created.status !== 201) {
    throw new Error(`signup falhou: ${created.status} ${JSON.stringify(created.body)}`);
  }
  app.get(getStorageToken()).onApplicationShutdown();
  const login = await request(server).post('/v1/auth/login').send({ email: body.email, password: body.password });
  app.get(getStorageToken()).onApplicationShutdown();
  return login;
}
