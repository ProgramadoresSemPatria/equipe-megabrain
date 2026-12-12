import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Attempt, DefenseSession } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { SendOptions } from 'pg-boss';
import { AI_CLIENT } from '../ai-client/ai-client.module';
import { unwrapAi } from '../ai-client/call';
import type { AiClient, AiSchemas } from '../ai-client/client';
import { LlmBudgetService } from '../ai-client/llm-budget.service';
import { transition } from '../attempts/domain/attempt-state';
import { pausedInfo } from '../attempts/domain/attempt-summary';
import { MAX_STAGE_TRIES, registerStageFailure } from '../attempts/domain/stage-tries';
import { currentAttempt } from '../attempts/user-state';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { timing } from '../config/domain/timing';
import { type AttemptJob, JobsService } from '../jobs/jobs.service';
import { DEFENSE_EVALUATE_QUEUE, DEFENSE_QUESTION_QUEUE, RESULTS_FINALIZE_QUEUE } from '../jobs/queues';
import { type DefenseDeadlineJobData, scheduleDefenseAnswer, scheduleDefenseStart } from './defense-deadlines';
import { PASS_MARK } from '../results/domain/scores';
import { PrismaService } from '../prisma/prisma.service';
import { CodeFilesService } from '../review/code-files.service';
import type { Locale } from '../review/domain/review';
import {
  DEFENSE_RUBRIC,
  type StoredTurn,
  allTurnsClosed,
  closedTurns,
  defenseStatus,
  isClosed,
  toStoredEvaluation,
  openTurn,
  outcomeOf,
  sessionLocale,
  usedTries,
} from './domain/defense';

export interface EvaluateJobData extends AttemptJob {
  sessionId: string;
}

export interface QuestionJobData extends AttemptJob {
  sessionId: string;
  /** Posição (0-based) da pergunta a gerar: quantas perguntas a sessão já tem. */
  index: number;
  locale?: Locale;
}

/**
 * O envio do job seguinte pode falhar depois do commit (rede, deploy). Os envios e a releitura do estado usam a mesma chave:
 * enquanto o job existe a releitura não duplica; se o envio se perdeu, ela reenfileira. A janela cobre a cadeia de retries da IA
 * (1 + 3 tentativas de até 120 s mais o backoff de 2/8/32 s), para a releitura não pagar a IA duas vezes.
 */
const REDRIVE_WINDOW_SECONDS = 600;
const once = (key: string): SendOptions => ({ singletonKey: key, singletonSeconds: REDRIVE_WINDOW_SECONDS });
const json = (value: unknown) => value as Prisma.InputJsonValue;
const turnsOf = (session: DefenseSession) => session.turns as unknown as StoredTurn[];

function unavailable(attempt: Attempt): DomainError {
  if (attempt.status === 'PAUSED') return new DomainError(409, 'ATTEMPT_PAUSED', 'Tentativa pausada');
  return new DomainError(409, 'INVALID_TRANSITION', 'Ação inválida para o estado atual', { status: attempt.status });
}

/** Defesa técnica (DEF-01..14): uma pergunta por vez, gerada pela IA em job, com prazo no servidor. */
@Injectable()
export class DefenseService {
  private readonly logger = new Logger(DefenseService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly budget: LlmBudgetService,
    private readonly code: CodeFilesService,
    @Inject(AI_CLIENT) private readonly ai: AiClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get timing() {
    return timing(this.config.demoMode);
  }

  private async attemptOf(userId: string): Promise<Attempt> {
    const attempt = await currentAttempt(this.prisma, userId);
    if (!attempt) throw new DomainError(404, 'NO_ACTIVE_ATTEMPT', 'Nenhuma tentativa');
    return attempt;
  }

  private lastSession(attemptId: string) {
    return this.prisma.defenseSession.findFirst({ where: { attemptId }, orderBy: { tryNumber: 'desc' } });
  }

  async state(userId: string, locale: Locale) {
    const first = await this.attemptOf(userId);
    const now = new Date();
    await this.expireDue(first.id, now);
    const attempt = await this.prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    const session = await this.lastSession(attempt.id);
    if (!session) throw new DomainError(409, 'STAGE_NOT_AVAILABLE', 'Etapa ainda não liberada', { status: attempt.status });
    await this.redrive(attempt, session, locale);
    return this.view(attempt, session, locale, now);
  }

  /** Inicia a defesa, ou a refação na 2ª janela (DEF-03, DEF-12, DEF-14); idempotente se já começou. */
  async start(userId: string, locale: Locale) {
    const first = await this.attemptOf(userId);
    const now = new Date();
    // DEF-02: a janela de 24 h pode ter vencido sem o job; o vencimento vale antes de iniciar.
    if (first.status === 'DEFENSE') await this.expireDue(first.id, now);
    const attempt = await this.prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    if (attempt.status !== 'DEFENSE') throw unavailable(attempt);
    const session = await this.lastSession(attempt.id);
    if (!session || session.finishedAt) throw unavailable(attempt);
    if (session.startedAt) return this.view(attempt, session, locale, now);

    const started = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.defenseSession.updateMany({
        where: { id: session.id, startedAt: null, finishedAt: null, deadlineVersion: session.deadlineVersion },
        data: { startedAt: now, deadlineVersion: { increment: 1 } },
      });
      if (updated.count !== 1) return false;
      await tx.attempt.update({ where: { id: attempt.id }, data: { defenseTries: session.tryNumber } });
      return true;
    });
    if (started) await this.enqueueQuestion(attempt.id, session.id, 0, locale);
    return this.view(attempt, (await this.lastSession(attempt.id))!, locale, now);
  }

  /** Registra a resposta da pergunta atual e pede a próxima à IA (DEF-03, DEF-05). */
  async answer(userId: string, body: unknown, locale: Locale) {
    const { turnIndex, text } = (body ?? {}) as { turnIndex?: unknown; text?: unknown };
    const fields: { field: string; code: string }[] = [];
    if (!Number.isInteger(turnIndex) || (turnIndex as number) < 1) fields.push({ field: 'turnIndex', code: 'INVALID_INDEX' });
    if (typeof text !== 'string' || text.trim() === '') fields.push({ field: 'text', code: 'REQUIRED' });
    else if (text.length > 20_000) fields.push({ field: 'text', code: 'TOO_LONG' });
    if (fields.length) throw new DomainError(400, 'VALIDATION_FAILED', 'Dados inválidos', { fields });

    const first = await this.attemptOf(userId);
    const now = new Date();
    // DEF-06: a pergunta vencida fecha vazia antes de aceitar a resposta, que então chega atrasada (409).
    if (first.status === 'DEFENSE') await this.expireDue(first.id, now);
    const attempt = await this.prisma.attempt.findUniqueOrThrow({ where: { id: first.id } });
    if (attempt.status !== 'DEFENSE') throw unavailable(attempt);
    const session = await this.lastSession(attempt.id);
    if (!session?.startedAt || session.finishedAt) throw unavailable(attempt);

    const open = openTurn(turnsOf(session));
    const mismatch = () =>
      new DomainError(409, 'TURN_INDEX_MISMATCH', 'Esta pergunta não está mais disponível', { currentIndex: closedTurns(turnsOf(session)).length + 1 });
    if (!open || open.index !== turnIndex) throw mismatch();

    if (!(await this.closeTurn(session, { answer: text as string, answeredAt: now.toISOString(), expired: false }))) throw mismatch();
    return this.view(await this.prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } }), (await this.lastSession(attempt.id))!, locale, now);
  }

  /**
   * Fecha a pergunta aberta (respondida ou vencida) e segue: próxima pergunta, ou a avaliação depois da última.
   * `deadlineVersion` muda a cada avanço; quem leu uma versão antiga não grava nada (devolve false).
   */
  private async closeTurn(session: DefenseSession, change: Pick<StoredTurn, 'answer' | 'answeredAt' | 'expired'>): Promise<boolean> {
    const turns = turnsOf(session).map((turn) => (isClosed(turn) ? turn : { ...turn, ...change }));
    const closed = closedTurns(turns).length;
    const done = closed >= session.totalQuestions;
    const ok = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.defenseSession.updateMany({
        where: { id: session.id, deadlineVersion: session.deadlineVersion, finishedAt: null },
        data: { turns: json(turns), currentIndex: closed, answerDeadlineAt: null, deadlineVersion: { increment: 1 } },
      });
      if (updated.count !== 1) return false;
      if (done) {
        const next = transition({ status: 'DEFENSE' }, 'DEFENSE_ANSWERED');
        if (next.ok) await tx.attempt.updateMany({ where: { id: session.attemptId, status: 'DEFENSE' }, data: { status: next.state.status } });
      }
      return true;
    });
    if (ok && done) await this.enqueueEvaluate(session.attemptId, session.id);
    if (ok && !done) await this.enqueueQuestion(session.attemptId, session.id, turns.length, sessionLocale(turns));
    return ok;
  }

  private async enqueueQuestion(attemptId: string, sessionId: string, index: number, locale: Locale, options: SendOptions = once(`${DEFENSE_QUESTION_QUEUE}:${sessionId}:${index}`)) {
    try {
      await this.jobs.send<QuestionJobData>(DEFENSE_QUESTION_QUEUE, { attemptId, sessionId, index, locale }, options);
    } catch (error) {
      this.logger.error(`falha ao enfileirar ${DEFENSE_QUESTION_QUEUE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async enqueueEvaluate(attemptId: string, sessionId: string, options: SendOptions = once(`${DEFENSE_EVALUATE_QUEUE}:${sessionId}`)) {
    try {
      await this.jobs.send<EvaluateJobData>(DEFENSE_EVALUATE_QUEUE, { attemptId, sessionId }, options);
    } catch (error) {
      this.logger.error(`falha ao enfileirar ${DEFENSE_EVALUATE_QUEUE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Job `defense.question` (DEF-04): idempotente; só gera se a sessão ainda espera exatamente esta pergunta. */
  async generateQuestion({ attemptId, sessionId, index, locale }: QuestionJobData): Promise<void> {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    const session = await this.prisma.defenseSession.findUnique({ where: { id: sessionId } });
    if (attempt?.status !== 'DEFENSE' || !session?.startedAt || session.finishedAt) return;
    const turns = turnsOf(session);
    if (turns.length !== index || allTurnsClosed(turns, session.totalQuestions)) return;

    const run = await this.prisma.challengeRun.findFirst({ where: { attemptId, review: { isNot: null } }, orderBy: { tryNumber: 'desc' }, include: { review: true } });
    if (!run?.review || !run.repoOwner || !run.repoName || !run.finalSha) throw new Error(`Tentativa ${attemptId} em DEFENSE sem revisão do código`);
    const previous = await this.prisma.defenseSession.findFirst({ where: { attemptId, tryNumber: session.tryNumber - 1 } });
    if (!(await this.budget.allow(attemptId, 'question'))) return;

    const lang = turns.length ? sessionLocale(turns) : (locale ?? 'pt');
    const files = await this.code.loadReviewed({ owner: run.repoOwner, name: run.repoName, sha: run.finalSha }, run.review.omittedFiles as string[]);
    const body: AiSchemas['DefenseQuestionRequest'] = {
      track: attempt.track,
      locale: lang,
      files,
      investigationPoints: run.review.investigationPoints as AiSchemas['InvestigationPoint'][],
      // Respostas do candidato seguem como dados; o `ai` as delimita no prompt (DEF-10).
      history: turns.map((turn) => ({ question: turn.question, answer: turn.answer })),
      previousQuestions: previous ? turnsOf(previous).map((turn) => turn.question) : [],
      index: index + 1,
      total: session.totalQuestions,
    };
    const result = await unwrapAi(this.ai.POST('/v1/defense/question', { body }));
    await this.budget.record(attemptId, result.usage);

    const turn: StoredTurn = { index: index + 1, question: result.question, anchor: result.anchor, answer: '', answeredAt: null, expired: false, locale: lang };
    // DEF-05: os 4 minutos (60 s no demo) contam a partir de agora, quando a pergunta existe para o candidato.
    const deadlineAt = new Date(Date.now() + this.timing.defenseAnswerMs);
    const saved = await this.prisma.defenseSession.updateMany({
      where: { id: session.id, deadlineVersion: session.deadlineVersion, finishedAt: null },
      data: { turns: json([...turns, turn]), answerDeadlineAt: deadlineAt, deadlineVersion: { increment: 1 } },
    });
    if (saved.count === 1) await scheduleDefenseAnswer(this.jobs, { id: session.id, attemptId, deadlineVersion: session.deadlineVersion + 1 }, deadlineAt);
  }

  /**
   * DEF-02/DEF-06 na leitura: vence a janela de início ou a pergunta aberta quando o prazo já passou.
   * Vale para o job atrasado ou a API desligada; tentativa pausada não vence nada (os prazos estão congelados).
   */
  async expireDue(attemptId: string, now: Date): Promise<void> {
    for (let i = 0; i < 3; i++) {
      const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
      const session = await this.prisma.defenseSession.findFirst({ where: { attemptId, finishedAt: null }, orderBy: { tryNumber: 'desc' } });
      if (attempt?.status !== 'DEFENSE' || !session) return;
      if (!session.startedAt) {
        if (session.startDeadlineAt > now) return;
        await this.failStart(attempt, session, now);
        continue;
      }
      const open = openTurn(turnsOf(session));
      if (!open || !session.answerDeadlineAt || session.answerDeadlineAt > now) return;
      if (!(await this.closeTurn(session, { answer: '', answeredAt: null, expired: true }))) return;
    }
  }

  /** Job `deadline.defense-start` e `deadline.defense-answer`: só age se o prazo agendado ainda é o vigente. */
  async expireFromJob({ attemptId, sessionId, version }: DefenseDeadlineJobData): Promise<void> {
    const session = await this.prisma.defenseSession.findUnique({ where: { id: sessionId } });
    if (!session || session.finishedAt || session.deadlineVersion !== version) return;
    await this.expireDue(attemptId, new Date());
  }

  /** DEF-02: janela de 24 h sem iniciar reprova a etapa, conforme ATT-06 (nova janela, DEF-14) e ATT-07 (FAILED e carência). */
  private async failStart(attempt: Attempt, session: DefenseSession, now: Date): Promise<void> {
    const t = this.timing;
    const failure = registerStageFailure('DEFENSE', session.tryNumber, t, now);
    const next = await this.prisma.$transaction(async (tx) => {
      const closed = await tx.defenseSession.updateMany({
        where: { id: session.id, startedAt: null, finishedAt: null, deadlineVersion: session.deadlineVersion },
        data: { finishedAt: now, deadlineVersion: { increment: 1 } },
      });
      if (closed.count !== 1) return null;
      await tx.attempt.update({ where: { id: attempt.id }, data: { defenseTries: session.tryNumber } });
      if (failure.outcome === 'RETRY') {
        return tx.defenseSession.create({
          data: { attemptId: attempt.id, tryNumber: session.tryNumber + 1, unlockedAt: now, startDeadlineAt: new Date(now.getTime() + t.defenseStartMs), totalQuestions: t.defenseQuestions, turns: [] },
        });
      }
      await tx.attempt.update({ where: { id: attempt.id }, data: { status: 'FAILED', endedAt: now } });
      await tx.user.update({ where: { id: attempt.userId }, data: { cooldownUntil: failure.cooldownUntil } });
      return null;
    });
    if (next) await scheduleDefenseStart(this.jobs, next);
  }

  /**
   * Job `defense.evaluate` (DEF-08, DEF-09, DEF-11, DEF-12): idempotente; nota por critério, e nota abaixo
   * de 60 reprova a etapa (ATT-06: refação com novas perguntas sobre o mesmo SHA; ATT-07: FAILED e carência).
   * Passou, a tentativa segue em `EVALUATING` até o resultado final (RES-*).
   */
  async evaluate({ attemptId, sessionId }: EvaluateJobData): Promise<void> {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    const session = await this.prisma.defenseSession.findUnique({ where: { id: sessionId } });
    if (attempt?.status !== 'EVALUATING' || !session) return;
    if (session.finishedAt) {
      // Avaliada e aprovada, mas o `results.finalize` não entrou na fila (o envio falhou ou o processo caiu): o reenvio deste job conserta.
      if ((session.score ?? 0) >= PASS_MARK) await this.sendFinalize(attemptId);
      return;
    }
    const turns = turnsOf(session);
    if (!allTurnsClosed(turns, session.totalQuestions)) return;

    const run = await this.prisma.challengeRun.findFirst({ where: { attemptId, review: { isNot: null } }, orderBy: { tryNumber: 'desc' }, include: { review: true } });
    if (!run?.review || !run.repoOwner || !run.repoName || !run.finalSha) throw new Error(`Tentativa ${attemptId} em EVALUATING sem revisão do código`);
    if (!(await this.budget.allow(attemptId, 'evaluate'))) return;

    const files = await this.code.loadReviewed({ owner: run.repoOwner, name: run.repoName, sha: run.finalSha }, run.review.omittedFiles as string[]);
    const body: AiSchemas['DefenseEvaluateRequest'] = {
      track: attempt.track,
      locale: sessionLocale(turns),
      files,
      // As respostas seguem como dados do candidato; vazia quando o tempo acabou (DEF-06).
      turns: turns.map((turn) => ({ index: turn.index, question: turn.question, anchor: turn.anchor as AiSchemas['Anchor'], answer: turn.answer })),
    };
    const result = await unwrapAi(this.ai.POST('/v1/defense/evaluate', { body }));
    await this.budget.record(attemptId, result.usage);
    const evaluation = toStoredEvaluation(result);

    const now = new Date();
    let retry: DefenseSession | null = null;
    await this.prisma.$transaction(async (tx) => {
      const done = await tx.defenseSession.updateMany({
        where: { id: session.id, finishedAt: null },
        data: { evaluation: json(evaluation), score: evaluation.score, finishedAt: now, deadlineVersion: { increment: 1 } },
      });
      if (done.count !== 1) return;
      await tx.attempt.update({ where: { id: attemptId }, data: { defenseScore: evaluation.score, defenseTries: session.tryNumber } });
      await tx.timelineEvent.create({ data: { attemptId, kind: 'DEFENSE_DONE', at: now, data: { score: evaluation.score } } });
      if (evaluation.score >= PASS_MARK) return;

      const failure = registerStageFailure('DEFENSE', session.tryNumber, this.timing, now);
      if (failure.outcome === 'RETRY') {
        const next = transition({ status: 'EVALUATING' }, 'RETRY_STAGE');
        if (next.ok) await tx.attempt.update({ where: { id: attemptId }, data: { status: next.state.status } });
        // DEF-12/DEF-14: nova janela de 24 h; as perguntas novas saem do mesmo SHA final ao iniciar.
        retry = await tx.defenseSession.create({
          data: { attemptId, tryNumber: session.tryNumber + 1, unlockedAt: now, startDeadlineAt: new Date(now.getTime() + this.timing.defenseStartMs), totalQuestions: this.timing.defenseQuestions, turns: [] },
        });
        return;
      }
      await tx.attempt.update({ where: { id: attemptId }, data: { status: 'FAILED', endedAt: now } });
      await tx.user.update({ where: { id: attempt.userId }, data: { cooldownUntil: failure.cooldownUntil } });
    });
    if (retry) await scheduleDefenseStart(this.jobs, retry);
    // Sem engolir o erro: o job falha, o reenvio manual (2/8/32 s) cai no ramo acima e, esgotado, a tentativa pausa com alerta.
    else if (evaluation.score >= PASS_MARK) await this.sendFinalize(attemptId);
  }

  /** Envio do `results.finalize` a partir do job de avaliação: a falha sobe com o próprio alerta (não é a IA que caiu). */
  private async sendFinalize(attemptId: string) {
    try {
      await this.jobs.send(RESULTS_FINALIZE_QUEUE, { attemptId }, once(`${RESULTS_FINALIZE_QUEUE}:${attemptId}`));
    } catch (error) {
      throw Object.assign(error instanceof Error ? error : new Error(String(error)), { alertKind: 'RESULTS_JOB_FAILED' });
    }
  }

  /** Defesa aprovada: o resultado final (RES-01..03) decide `APPROVED` ou `FAILED`. */
  private async enqueueFinalize(attemptId: string, options: SendOptions = {}) {
    try {
      await this.jobs.send(RESULTS_FINALIZE_QUEUE, { attemptId }, options);
    } catch (error) {
      this.logger.error(`falha ao enfileirar ${RESULTS_FINALIZE_QUEUE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Na leitura: se a sessão espera um job que nunca entrou na fila (o envio falhou depois do commit), reenfileira.
   * Mesma ideia de `expireDue`: o estado que o candidato lê não fica preso a um envio perdido.
   */
  private async redrive(attempt: Attempt, session: DefenseSession, locale: Locale): Promise<void> {
    const turns = turnsOf(session);
    if (attempt.status === 'EVALUATING') {
      if (!session.finishedAt && allTurnsClosed(turns, session.totalQuestions)) return this.enqueueEvaluate(attempt.id, session.id);
      if (session.finishedAt && (session.score ?? 0) >= PASS_MARK) return this.enqueueFinalize(attempt.id, once(`${RESULTS_FINALIZE_QUEUE}:${attempt.id}`));
      return;
    }
    if (attempt.status === 'DEFENSE' && session.startedAt && !session.finishedAt && !openTurn(turns) && !allTurnsClosed(turns, session.totalQuestions)) {
      // A 1ª pergunta ainda não tem turno que guarde o idioma: vale o da leitura, como em `start`.
      await this.enqueueQuestion(attempt.id, session.id, turns.length, turns.length ? sessionLocale(turns) : locale);
    }
  }

  /** Depois da retomada pelo admin: refaz o que o job parado deixou pendente nesta etapa. */
  async afterResume(attemptId: string): Promise<void> {
    const session = await this.prisma.defenseSession.findFirst({ where: { attemptId, finishedAt: null }, orderBy: { tryNumber: 'desc' } });
    if (!session) {
      // Defesa já avaliada e aprovada, mas o `results.finalize` falhou: refaz o resultado.
      const last = await this.lastSession(attemptId);
      if (last?.finishedAt && (last.score ?? 0) >= PASS_MARK) await this.enqueueFinalize(attemptId);
      return;
    }
    // A retomada recriou os prazos com o tempo que restava e mudou a versão: reagenda os jobs (ATT-10).
    if (!session.startedAt) return scheduleDefenseStart(this.jobs, session);
    const turns = turnsOf(session);
    if (openTurn(turns)) {
      if (session.answerDeadlineAt) await scheduleDefenseAnswer(this.jobs, session, session.answerDeadlineAt);
    } else if (allTurnsClosed(turns, session.totalQuestions)) {
      await this.enqueueEvaluate(attemptId, session.id, {});
    } else {
      await this.enqueueQuestion(attemptId, session.id, turns.length, sessionLocale(turns), {});
    }
  }

  private async view(attempt: Attempt, session: DefenseSession, locale: Locale, now: Date) {
    const turns = turnsOf(session);
    const status = defenseStatus({ ...session, turns });
    const open = openTurn(turns);
    const previous = status === 'RETRY_AVAILABLE' ? await this.prisma.defenseSession.findFirst({ where: { attemptId: attempt.id, tryNumber: session.tryNumber - 1 } }) : null;
    const scored = status === 'RETRY_AVAILABLE' ? previous : session;
    const result =
      scored?.finishedAt && scored.score !== null
        ? { score: scored.score, passed: scored.score >= 60, outcome: outcomeOf(scored.score, scored.tryNumber) }
        : null;
    // DEF-02: a tentativa encerrada sem ter começado (janela de 24 h vencida) não tem avaliação, logo não tem nota.
    const missedStartDeadline = Boolean(scored?.finishedAt && !scored.startedAt);

    return {
      status,
      tryNumber: usedTries(session),
      maxTries: MAX_STAGE_TRIES,
      unlockedAt: session.unlockedAt.toISOString(),
      startDeadlineAt: session.startDeadlineAt.toISOString(),
      startedAt: session.startedAt?.toISOString() ?? null,
      totalQuestions: session.totalQuestions,
      turns: closedTurns(turns).map(({ index, question, anchor, answer, answeredAt, expired }) => ({
        index,
        question,
        anchor: { path: anchor.path, startLine: anchor.startLine, endLine: anchor.endLine },
        answer,
        answeredAt,
        expired,
      })),
      // ATT-10: pausada, o prazo fica congelado e vem `null` (o tempo que restava está em `GET /v1/me`); a pergunta continua visível.
      current:
        open && session.answerDeadlineAt
          ? { index: open.index, question: open.question, anchor: open.anchor, deadlineAt: attempt.status === 'PAUSED' ? null : session.answerDeadlineAt.toISOString() }
          : null,
      generatingQuestion: status === 'IN_PROGRESS' && !open,
      rubric: DEFENSE_RUBRIC.map(({ id, label, weight }) => ({ id, label: label[locale], weight })),
      result,
      missedStartDeadline,
      paused: attempt.status === 'PAUSED' ? { ...pausedInfo(attempt), pausedFrom: attempt.pausedFrom } : null,
      serverTime: now.toISOString(),
    };
  }
}
