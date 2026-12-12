import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { canonicalize, hashPayload, signPayload } from '../src/certificates/domain/signing';
import { SigningKeyService } from '../src/certificates/signing-key.service';
import { IssueService } from '../src/certificates/issue.service';
import { createApp } from '../src/create-app';
import { FINAL_SHA, resetDb, seedDefense, storedEvaluation, turn, signupSession } from './support/helpers';

const HOUR = 3_600_000;
const STARTED_AT = new Date(Date.now() - 3 * HOUR);
const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');

describe('T56 verificação pública', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminCookie: string;
  let ownerId: string;
  let code: string;
  let attemptId: string;

  beforeAll(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    app = await createApp();
    await app.init();
    await resetDb(prisma);
    const server = app.getHttpServer();
    await signupSession(app, { name: 'Admin', email: 'admin@example.com', password: 'correct-horse-9' });
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    adminCookie = cookiesOf(await request(server).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' }));
    const owner = await signupSession(app, { name: 'Ana Ribeiro', email: 'ana@example.com', password: 'correct-horse-9' });
    ownerId = owner.body.user.id;
  });

  /** Tentativa aprovada completa e o certificado emitido pelo próprio serviço de emissão. */
  beforeEach(async () => {
    await prisma.timelineEvent.deleteMany();
    await prisma.integritySignal.deleteMany();
    await prisma.certificate.deleteMany();
    await prisma.codeReview.deleteMany();
    await prisma.stepSubmission.deleteMany();
    await prisma.challengeRun.deleteMany();
    await prisma.defenseSession.deleteMany();
    await prisma.theorySession.deleteMany();
    await prisma.attempt.deleteMany({ where: { userId: ownerId } });
    const { attempt, run } = await seedDefense(prisma, ownerId, {
      attempt: { status: 'APPROVED', defenseScore: 86, finalScore: 83, hasIntegritySignals: true },
      defense: {
        startedAt: new Date(Date.now() - 600_000),
        finishedAt: new Date(),
        totalQuestions: 2,
        currentIndex: 2,
        turns: [turn(1, 'answered', 'Usei k=4 porque o corpus é pequeno.'), turn(2, 'expired')],
        score: 86,
        evaluation: storedEvaluation(),
      },
    });
    attemptId = attempt.id;
    await prisma.theorySession.create({
      data: {
        attemptId,
        tryNumber: 1,
        questions: [{ questionId: 'q-secreta-1', version: 'v1', optionOrder: ['a', 'b'] }, { questionId: 'q-secreta-2', version: 'v1', optionOrder: ['a', 'b'] }],
        answers: [{ index: 1, optionId: 'a', correct: true, expired: false }, { index: 2, optionId: 'b', correct: false, expired: false }],
        score: 87,
        finishedAt: new Date(),
      },
    });
    await prisma.stepSubmission.createMany({
      data: [
        { challengeRunId: run.id, step: 1, sha: FINAL_SHA, status: 'ACCEPTED', testResults: [{ name: 'test_retrieve_returns_k', passed: true, source: 'assert len(x) == 4' }, { name: 'test_empty_query', passed: false }] },
        { challengeRunId: run.id, step: 2, sha: FINAL_SHA, status: 'ACCEPTED', testResults: [{ name: 'test_answer_cites', passed: true }] },
      ],
    });
    await prisma.timelineEvent.createMany({
      data: [
        { attemptId, kind: 'STEP_ACCEPTED', at: new Date(Date.now() - 2 * HOUR), data: { step: 1, sha: FINAL_SHA } },
        { attemptId, kind: 'ATTEMPT_STARTED', at: STARTED_AT, data: { track: 'AI_ENGINEER' } },
      ],
    });
    await prisma.integritySignal.create({ data: { attemptId, kind: 'TAB_SWITCH', stage: 'THEORY', detail: { questionIndex: 4 } } });
    await app.get(IssueService).issue({ attemptId });
    code = (await prisma.certificate.findUniqueOrThrow({ where: { attemptId } })).code;
  });

  afterAll(async () => {
    nock.enableNetConnect();
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const verify = (path = code, lang = 'pt-BR') => request(app.getHttpServer()).get(`/v1/verify/${path}`).set('Accept-Language', lang);

  it('VER-01 sem login mostra status, nome, role, datas de emissão e validade e nota final', async () => {
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });

    const res = await verify();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code, status: 'VALID', name: 'Ana Ribeiro', track: 'AI_ENGINEER', issuedAt: cert.issuedAt.toISOString(), expiresAt: cert.expiresAt.toISOString(), revokedAt: null, finalScore: 83 });
  });

  it('VER-02 recalcula e confere a assinatura e mostra o hash do payload', async () => {
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });

    const res = await verify();

    expect(res.body.signature).toEqual({ valid: true, algorithm: 'Ed25519', keyId: 'skp-test', payloadHash: hashPayload(canonicalize(cert.payload as never)), publicKeyUrl: '/.well-known/skillproof-signing-key' });
  });

  it('VER-03 payload adulterado dá assinatura inválida no lugar de válido, sem evidências', async () => {
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    await prisma.certificate.update({ where: { code }, data: { payload: { ...(cert.payload as object), scores: { theory: 100, challenge: 100, defense: 100, final: 100 } } } });

    const res = await verify();

    expect(res.body).toMatchObject({ status: 'INVALID_SIGNATURE', signature: { valid: false }, evidence: null });
  });

  it('VER-03 hash gravado que não bate com o payload também dá assinatura inválida', async () => {
    await prisma.certificate.update({ where: { code }, data: { payloadHash: '0'.repeat(64) } });

    expect((await verify()).body).toMatchObject({ status: 'INVALID_SIGNATURE', signature: { valid: false } });
  });

  it('VER-04 código inexistente ou malformado é 404 CERTIFICATE_NOT_FOUND', async () => {
    for (const missing of ['SKP-0000-0000', 'qualquer-coisa']) {
      const res = await verify(missing);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ status: 404, code: 'CERTIFICATE_NOT_FOUND' });
    }
  });

  it('VER-05 mostra o link do repositório e o SHA final avaliado', async () => {
    expect((await verify()).body.evidence.challenge).toMatchObject({ repoUrl: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k', finalSha: FINAL_SHA });
  });

  it('VER-06 mostra a nota de cada etapa e as notas e justificativas por critério da revisão e da defesa', async () => {
    const { evidence } = (await verify()).body;

    expect([evidence.theory.score, evidence.challenge.score, evidence.defense.score]).toEqual([87, 78, 86]);
    expect(evidence.challenge).toMatchObject({ testsScore: 60, reviewScore: 18 });
    expect(evidence.challenge.review.criteria.map((c: { id: string; score: number; justification: string }) => [c.id, c.score, c.justification])).toEqual([
      ['CORRECTNESS', 5, 'Justificativa de CORRECTNESS'],
      ['DESIGN', 6, 'Justificativa de DESIGN'],
      ['READABILITY', 3, 'Justificativa de READABILITY'],
      ['TRACK_SPECIFIC', 4, 'Justificativa de TRACK_SPECIFIC'],
    ]);
    expect(evidence.defense.evaluation.criteria.map((c: { id: string; score: number; justification: string }) => [c.id, c.score, c.justification])[0]).toEqual(['CODE_UNDERSTANDING', 23, 'Justificativa CODE_UNDERSTANDING']);
  });

  it('VER-06 os rótulos dos critérios seguem o Accept-Language', async () => {
    expect((await verify(code, 'pt-BR')).body.evidence.challenge.review.criteria[0].label).toBe('Critério CORRECTNESS');
    expect((await verify(code, 'en-US')).body.evidence.challenge.review.criteria[0].label).toBe('Criterion CORRECTNESS');
  });

  it('VER-07 mostra nome e resultado dos testes de cada etapa, sem o código dos testes', async () => {
    const res = await verify();

    const [step1, step2, step3] = res.body.evidence.challenge.steps;
    expect(step1).toMatchObject({ number: 1, passed: 1, total: 2, tests: [{ name: 'test_retrieve_returns_k', passed: true }, { name: 'test_empty_query', passed: false }] });
    expect(step2).toMatchObject({ number: 2, passed: 1, total: 1 });
    expect(step3).toMatchObject({ number: 3, passed: 0, total: 0, tests: [] });
    expect(JSON.stringify(res.body)).not.toContain('assert len');
  });

  it('VER-08 mostra as perguntas da defesa, as respostas e a justificativa da IA', async () => {
    const { turns } = (await verify()).body.evidence.defense;

    expect(turns).toMatchObject([
      { index: 1, question: 'Pergunta 1 sobre o código?', answer: 'Usei k=4 porque o corpus é pequeno.', assessment: 'Justificou com experimento próprio.' },
      { index: 2, question: 'Pergunta 2 sobre o código?', answer: '', assessment: '' },
    ]);
  });

  it('VER-09 e VER-11 THEORY_DONE, REPO_CREATED e CHALLENGE_CLOSED saem com o mínimo e sem questões nem sinais de integridade', async () => {
    const sensitive = { questionIds: ['q-secreta-1'], tabSwitches: 4, integrity: { kind: 'TAB_SWITCH' } };
    await prisma.timelineEvent.createMany({
      data: [
        { attemptId, kind: 'THEORY_DONE', at: new Date(Date.now() - 3 * HOUR), data: { score: 87, ...sensitive } },
        { attemptId, kind: 'REPO_CREATED', at: new Date(Date.now() - 2 * HOUR), data: { repoUrl: 'https://github.com/ana/repo-secreto', ...sensitive } },
        { attemptId, kind: 'CHALLENGE_CLOSED', at: new Date(Date.now() - HOUR), data: { reason: 'FINISHED', finalSha: FINAL_SHA, stepsDone: 3, ...sensitive } },
      ],
    });

    const res = await verify();

    const byKind = (kind: string) => res.body.evidence.timeline.find((e: { kind: string }) => e.kind === kind).data;
    expect(byKind('THEORY_DONE')).toEqual({ score: 87 });
    expect(byKind('REPO_CREATED')).toBeNull();
    expect(byKind('CHALLENGE_CLOSED')).toEqual({ reason: 'FINISHED', finalSha: FINAL_SHA, stepsDone: 3 });
    const timeline = JSON.stringify(res.body.evidence.timeline).toLowerCase();
    for (const leak of ['questionids', 'q-secreta', 'tabswitches', 'integrity', 'repo-secreto']) expect(timeline).not.toContain(leak);
  });

  it('VER-09 mostra a linha do tempo com horários do servidor, em ordem, incluindo a emissão', async () => {
    const { timeline } = (await verify()).body.evidence;

    expect(timeline.map((e: { kind: string }) => e.kind)).toEqual(['ATTEMPT_STARTED', 'STEP_ACCEPTED', 'CERT_ISSUED']);
    expect(timeline[0].at).toBe(STARTED_AT.toISOString());
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    expect(timeline[2].at).toBe(cert.issuedAt.toISOString());
  });

  it('VER-09 e VER-11 a linha do tempo repassa só os campos permitidos de cada evento, nunca um sinal de integridade', async () => {
    await prisma.timelineEvent.create({
      data: { attemptId, kind: 'STEP_ACCEPTED', at: new Date(Date.now() - HOUR), data: { step: 2, sha: FINAL_SHA, tabSwitches: 7, integrity: { kind: 'TAB_SWITCH' } } },
    });

    const res = await verify();

    expect(res.body.evidence.timeline.find((e: { data: { step?: number } | null }) => e.data?.step === 2).data).toEqual({ step: 2, sha: FINAL_SHA });
    const body = JSON.stringify(res.body).toLowerCase();
    for (const leak of ['tabswitches', 'integrity']) expect(body).not.toContain(leak);
  });

  it('VER-09 a linha do tempo pública não mostra tipos de evento fora do contrato', async () => {
    await prisma.timelineEvent.create({ data: { attemptId, kind: 'TAB_SWITCH', at: new Date(Date.now() - HOUR), data: { questionIndex: 4 } } });

    const { timeline } = (await verify()).body.evidence;

    expect(timeline.map((e: { kind: string }) => e.kind)).toEqual(['ATTEMPT_STARTED', 'STEP_ACCEPTED', 'CERT_ISSUED']);
  });

  it.each([
    ['sem a sessão de teoria', () => prisma.theorySession.deleteMany({ where: { attemptId } })],
    ['sem a sessão de defesa', () => prisma.defenseSession.deleteMany({ where: { attemptId } })],
    ['sem o code review', () => prisma.codeReview.deleteMany({ where: { challengeRun: { attemptId } } })],
  ])('VER-13 tentativa aprovada %s não derruba a verificação: devolve o cabeçalho e evidence null', async (_name, removeData) => {
    await removeData();

    const res = await verify();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code, status: 'VALID', name: 'Ana Ribeiro', finalScore: 83, signature: { valid: true }, evidence: null });
  });

  it.each([
    ['avaliação da defesa', () => prisma.defenseSession.updateMany({ where: { attemptId }, data: { evaluation: { score: 'x' } } })],
    ['turnos da defesa', () => prisma.defenseSession.updateMany({ where: { attemptId }, data: { turns: { nao: 'lista' } } })],
    ['critérios do code review', () => prisma.codeReview.updateMany({ where: { challengeRun: { attemptId } }, data: { criteria: { items: 'x' } } })],
    ['respostas da teoria', () => prisma.theorySession.updateMany({ where: { attemptId }, data: { answers: { nao: 'lista' } } })],
  ])('VER-13 %s em formato inválido não derruba a verificação: cabeçalho com evidence null', async (_name, corrupt) => {
    await corrupt();

    const res = await verify();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code, status: 'VALID', signature: { valid: true }, evidence: null });
  });

  it('VER-10 da teoria mostra só a nota e a contagem, nunca as questões', async () => {
    const res = await verify();

    expect(res.body.evidence.theory).toEqual({ score: 87, weight: 0.2, correctCount: 1, total: 2 });
    expect(JSON.stringify(res.body)).not.toContain('q-secreta');
  });

  it('VER-11 nunca mostra sinais de integridade', async () => {
    expect(await prisma.integritySignal.count({ where: { attemptId } })).toBe(1);

    const body = JSON.stringify((await verify()).body).toLowerCase();

    for (const leak of ['tab_switch', 'integrity', 'signals', 'questionindex']) expect(body).not.toContain(leak);
  });

  it('VER-12 passada a validade o status é EXPIRED e as evidências continuam públicas', async () => {
    // A validade que vale é a do payload assinado: o certificado é emitido já vencido, com assinatura própria.
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    const expiresAt = new Date(Date.now() - 1000);
    const payload = { ...(cert.payload as object), expiresAt: expiresAt.toISOString() };
    const canonical = canonicalize(payload as never);
    await prisma.certificate.update({
      where: { code },
      data: { payload, payloadHash: hashPayload(canonical), signature: signPayload(canonical, app.get(SigningKeyService).privateKey), expiresAt },
    });

    const res = await verify();

    expect(res.body.status).toBe('EXPIRED');
    expect(res.body.evidence.challenge.finalSha).toBe(FINAL_SHA);
  });

  it('VER-03 payload de outro certificado copiado para este (código diferente) dá assinatura inválida', async () => {
    await prisma.certificate.update({ where: { code }, data: { code: 'SKP-ZZZZ-ZZZZ' } });

    const res = await verify('SKP-ZZZZ-ZZZZ');

    expect(res.body).toMatchObject({ status: 'INVALID_SIGNATURE', signature: { valid: false }, evidence: null });
  });

  it('VER-01 o cabeçalho vem do payload assinado: mudar nome ou validade nas colunas não altera o que é mostrado', async () => {
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    await prisma.user.update({ where: { id: ownerId }, data: { name: 'Outra Pessoa' } });
    await prisma.certificate.update({ where: { code }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await verify();

    expect(res.body).toMatchObject({ status: 'VALID', name: 'Ana Ribeiro', expiresAt: (cert.payload as { expiresAt: string }).expiresAt });
    await prisma.user.update({ where: { id: ownerId }, data: { name: 'Ana Ribeiro' } });
  });

  it('VER-13 a página continua igual sem o repositório: tudo vem do banco, sem chamar o GitHub', async () => {
    const before = (await verify()).body;
    // Repositório apagado: qualquer chamada externa falharia (rede bloqueada pelo nock) e o dado seria perdido.
    await prisma.challengeRun.updateMany({ where: { attemptId }, data: { repoOwner: null, repoName: null } });

    const after = (await verify()).body;

    expect(after).toEqual(before);
    expect(after.evidence.challenge.repoUrl).toBe('https://github.com/anaribeiro/skillproof-ai-engineer-7f3k');
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('ADM-03 certificado revogado pelo admin aparece como REVOKED na verificação, só com o cabeçalho', async () => {
    const revoked = await request(app.getHttpServer()).post(`/v1/admin/certificates/${code}/revoke`).set('Cookie', adminCookie).send({ reason: 'Defesa feita por outra pessoa.' });
    expect(revoked.status).toBe(200);

    const res = await verify();

    expect(res.body).toMatchObject({ code, status: 'REVOKED', revokedAt: revoked.body.revokedAt, signature: { valid: true }, evidence: null });
  });

  it('ADM-03 precedência: payload adulterado de um certificado revogado continua INVALID_SIGNATURE', async () => {
    await prisma.certificate.update({ where: { code }, data: { revokedAt: new Date(), revokeReason: 'x', payload: { code, name: 'Outro' } } });

    expect((await verify()).body.status).toBe('INVALID_SIGNATURE');
  });
});
