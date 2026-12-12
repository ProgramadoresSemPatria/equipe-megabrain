import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';

const OPTION_IDS = ['a', 'b', 'c', 'd'];
const bank = Array.from({ length: 40 }, (_, i) => ({
  id: `fs-${String(i + 1).padStart(3, '0')}`,
  version: 'v1',
  track: 'FULL_STACK' as const,
  content: {
    prompt: { pt: `Pergunta ${i + 1}?`, en: `Question ${i + 1}?` },
    options: OPTION_IDS.map((id) => ({ id, text: { pt: `Opção ${id}`, en: `Option ${id}` } })),
    answer: OPTION_IDS[i % 4]!,
    tags: [],
  },
}));
import { signupSession } from './support/helpers';

describe('T35 sinal de resposta logo depois de voltar à aba', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const originalDemo = process.env.DEMO_MODE;
  let session: string;
  let attemptId: string;

  async function clean() {
    await prisma.integritySignal.deleteMany();
    await prisma.theorySession.deleteMany();
    await prisma.adminAlert.deleteMany();
    await prisma.defenseSession.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
    await prisma.question.deleteMany();
  }

  beforeAll(async () => {
    process.env.DEMO_MODE = 'false';
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await clean();
    await prisma.question.createMany({ data: bank });
    const res = await signupSession(app, { name: 'Ana', email: 'ana@example.com', password: 'correct-horse-9' });
    session = (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
    const attempt = await request(app.getHttpServer()).post('/v1/attempts').set('Cookie', session).send({ track: 'FULL_STACK' });
    attemptId = attempt.body.id;
    await request(app.getHttpServer()).post('/v1/attempts/current/theory/start').set('Cookie', session);
  });

  afterAll(async () => {
    await clean();
    await app.close();
    await prisma.$disconnect();
    if (originalDemo === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemo;
  });

  const http = () => request(app.getHttpServer());
  const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

  const tabSwitch = (returnedMsAgo: number, kind = 'TAB_SWITCH') =>
    http()
      .post('/v1/attempts/current/signals')
      .set('Cookie', session)
      .send({ kind, stage: 'THEORY', at: iso(returnedMsAgo), leftAt: iso(returnedMsAgo + 5000), returnedAt: iso(returnedMsAgo) });

  async function answerCurrent() {
    const s = await prisma.theorySession.findFirstOrThrow({ where: { attemptId } });
    const ref = (s.questions as Array<{ optionOrder: string[] }>)[s.currentIndex]!;
    const res = await http().post('/v1/attempts/current/theory/answer').set('Cookie', session).send({ questionIndex: s.currentIndex + 1, optionId: ref.optionOrder[0] });
    expect(res.status).toBe(200);
  }

  const quickSignals = () => prisma.integritySignal.findMany({ where: { attemptId, kind: 'QUICK_ANSWER_AFTER_RETURN' } });

  it('resposta 9 s depois do retorno gera o sinal', async () => {
    expect((await tabSwitch(9000)).status).toBe(204);
    await answerCurrent();
    const rows = await quickSignals();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stage: 'THEORY', detail: { questionIndex: 1 } });
  });

  it('resposta 11 s depois do retorno não gera o sinal', async () => {
    await tabSwitch(11000);
    await answerCurrent();
    expect(await quickSignals()).toHaveLength(0);
  });

  it('sem troca de aba não gera o sinal', async () => {
    await answerCurrent();
    expect(await quickSignals()).toHaveLength(0);
  });

  it('perda de foco sem troca de aba não conta como retorno', async () => {
    await tabSwitch(2000, 'WINDOW_BLUR');
    await answerCurrent();
    expect(await quickSignals()).toHaveLength(0);
  });

  it('retorno futuro informado pelo navegador não amplia a janela', async () => {
    await http()
      .post('/v1/attempts/current/signals')
      .set('Cookie', session)
      .send({ kind: 'TAB_SWITCH', stage: 'THEORY', at: iso(0), returnedAt: new Date(Date.now() + 3_600_000).toISOString() });
    await answerCurrent();
    expect(await quickSignals()).toHaveLength(1); // retorno = recebimento: a resposta imediata gera sinal
    const row = (await quickSignals())[0]!;
    expect((row.detail as { secondsAfterReturn: number }).secondsAfterReturn).toBeLessThanOrEqual(1);
  });

  it('não muda a nota nem o resultado da teoria', async () => {
    await tabSwitch(1000);
    await answerCurrent();
    const s = await prisma.theorySession.findFirstOrThrow({ where: { attemptId } });
    expect(s.score).toBeNull();
    expect(s.currentIndex).toBe(1);
  });
});
