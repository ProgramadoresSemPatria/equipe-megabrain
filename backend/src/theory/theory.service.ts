import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Attempt, type TheorySession } from '@prisma/client';
import { transition } from '../attempts/domain/attempt-state';
import { MAX_STAGE_TRIES, registerStageFailure } from '../attempts/domain/stage-tries';
import { currentAttempt } from '../attempts/user-state';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { timing } from '../config/domain/timing';
import type { QuestionContent } from '../content/sync';
import { IntegrityService } from '../integrity/integrity.service';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { PASS_MARK } from '../results/domain/scores';
import { InsufficientQuestionBankError, THEORY_QUESTION_COUNT, drawQuestions, scoreTheory, shuffleOptions } from './domain/theory';

export type Locale = 'pt' | 'en';

export const THEORY_DEADLINE_QUEUE = 'deadline.theory-question';

export interface TheoryDeadlineJobData {
  attemptId: string;
  sessionId: string;
  version: number;
}

interface SessionQuestion {
  questionId: string;
  version: string;
  optionOrder: string[];
}

interface SessionAnswer {
  index: number;
  optionId: string | null;
  correct: boolean;
  answeredAt: string;
  expired: boolean;
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

/** Id do job por (sessão, versão), para cancelar o prazo da questão já respondida sem guardar o id. */
export function deadlineJobId(sessionId: string, version: number): string {
  const h = createHash('sha256').update(`${sessionId}:${version}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function invalidTransition(attempt: Attempt): DomainError {
  if (attempt.status === 'PAUSED') return new DomainError(409, 'ATTEMPT_PAUSED', 'Tentativa pausada');
  return new DomainError(409, 'INVALID_TRANSITION', 'Ação inválida para o estado atual', { status: attempt.status });
}

/** Teoria (THEO-01..11): uma questão por vez, prazo no servidor, sem gabarito na resposta. */
@Injectable()
export class TheoryService {
  private readonly logger = new Logger(TheoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly integrity: IntegrityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get questionMs() {
    return timing(this.config.demoMode).theoryQuestionMs;
  }

  private async attemptOf(userId: string): Promise<Attempt> {
    const attempt = await currentAttempt(this.prisma, userId);
    if (!attempt) throw new DomainError(404, 'NO_ACTIVE_ATTEMPT', 'Nenhuma tentativa');
    return attempt;
  }

  private lastSession(attemptId: string) {
    return this.prisma.theorySession.findFirst({ where: { attemptId }, orderBy: { tryNumber: 'desc' } });
  }

  async state(userId: string, locale: Locale) {
    const attempt = await this.attemptOf(userId);
    const now = new Date();
    await this.expireDue(attempt.id, now);
    return this.view(attempt, locale, now);
  }

  /**
   * THEO-05 na leitura: vence a questão atual enquanto o prazo já passou. Cada vencimento abre a
   * próxima com prazo contado do vencimento anterior, então um job atrasado ou a API desligada
   * alcançam o agora sem dar tempo extra.
   */
  async expireDue(attemptId: string, now: Date) {
    for (let i = 0; i < THEORY_QUESTION_COUNT; i++) {
      const session = await this.lastSession(attemptId);
      if (!session || session.finishedAt || !session.questionDeadlineAt || session.questionDeadlineAt > now) return;
      await this.advance(session, { optionId: null, correct: false, expired: true }, session.questionDeadlineAt);
    }
  }

  /** Job `deadline.theory-question`: só age se o prazo agendado ainda é o vigente (mesma versão). */
  async expireFromJob({ attemptId, sessionId, version }: TheoryDeadlineJobData) {
    const session = await this.prisma.theorySession.findUnique({ where: { id: sessionId } });
    if (!session || session.finishedAt || session.deadlineVersion !== version) return;
    await this.expireDue(attemptId, new Date());
  }

  private async schedule(session: { id: string; attemptId: string }, version: number, deadlineAt: Date) {
    try {
      await this.jobs.send<TheoryDeadlineJobData>(
        THEORY_DEADLINE_QUEUE,
        { attemptId: session.attemptId, sessionId: session.id, version },
        { id: deadlineJobId(session.id, version), startAfter: deadlineAt },
      );
    } catch (error) {
      // Sem o job, a leitura ainda aplica o vencimento (expireDue); não derruba a resposta já gravada.
      this.logger.error(`falha ao agendar ${THEORY_DEADLINE_QUEUE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // O job obsoleto seria um no-op, mas ocupa o worker (1 job por polling) e atrasa os prazos reais.
  private async unschedule(sessionId: string, version: number) {
    try {
      await this.jobs.cancel(THEORY_DEADLINE_QUEUE, deadlineJobId(sessionId, version));
    } catch (error) {
      this.logger.error(`falha ao cancelar ${THEORY_DEADLINE_QUEUE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Inicia a teoria ou a refaz depois da 1ª reprovação (THEO-01, THEO-10); idempotente em andamento. */
  async start(userId: string, locale: Locale) {
    const attempt = await this.attemptOf(userId);
    if (attempt.status !== 'THEORY') throw invalidTransition(attempt);
    const last = await this.lastSession(attempt.id);
    const now = new Date();
    if (last && !last.finishedAt) {
      await this.expireDue(attempt.id, now);
      return this.view(attempt, locale, now);
    }
    const tryNumber = (last?.tryNumber ?? 0) + 1;
    if (tryNumber > MAX_STAGE_TRIES) throw invalidTransition(attempt);

    const bank = await this.prisma.question.findMany({ where: { track: attempt.track, active: true }, orderBy: { id: 'asc' } });
    const seed = `${attempt.id}:${tryNumber}`;
    let drawn: typeof bank;
    try {
      drawn = drawQuestions(bank, seed);
    } catch (error) {
      if (!(error instanceof InsufficientQuestionBankError)) throw error;
      this.logger.error(`Trilha ${attempt.track} sem questões suficientes: ${error.available} ativas, mínimo ${error.minimum}`);
      throw new DomainError(503, 'SERVICE_UNAVAILABLE', 'Trilha sem questões suficientes');
    }
    const questions: SessionQuestion[] = drawn.map((q) => ({
      questionId: q.id,
      version: q.version,
      optionOrder: shuffleOptions((q.content as unknown as QuestionContent).options.map((o) => o.id), seed, q.id),
    }));
    const deadlineAt = new Date(now.getTime() + this.questionMs);
    try {
      const [created] = await this.prisma.$transaction([
        this.prisma.theorySession.create({ data: { attemptId: attempt.id, tryNumber, questions: json(questions), answers: [], questionDeadlineAt: deadlineAt } }),
        this.prisma.attempt.update({ where: { id: attempt.id }, data: { theoryTries: tryNumber } }),
      ]);
      await this.schedule(created, created.deadlineVersion, deadlineAt);
    } catch (error) {
      // Duas requisições de início ao mesmo tempo: a segunda devolve a sessão que a primeira criou.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
    return this.view(attempt, locale, now);
  }

  /** Registra a resposta da questão atual e mostra a próxima; não há volta (THEO-04). */
  async answer(userId: string, body: unknown, locale: Locale) {
    const { questionIndex, optionId } = (body ?? {}) as { questionIndex?: unknown; optionId?: unknown };
    const fields: { field: string; code: string }[] = [];
    if (!Number.isInteger(questionIndex) || (questionIndex as number) < 1 || (questionIndex as number) > THEORY_QUESTION_COUNT) {
      fields.push({ field: 'questionIndex', code: 'INVALID_INDEX' });
    }
    if (typeof optionId !== 'string' || !optionId) fields.push({ field: 'optionId', code: 'REQUIRED' });
    if (fields.length) throw new DomainError(400, 'VALIDATION_FAILED', 'Dados inválidos', { fields });

    const attempt = await this.attemptOf(userId);
    if (attempt.status !== 'THEORY') throw invalidTransition(attempt);
    const now = new Date();
    await this.expireDue(attempt.id, now);
    const session = await this.lastSession(attempt.id);
    if (!session) throw invalidTransition(attempt);
    // A última questão venceu e encerrou a teoria antes desta resposta.
    if (session.finishedAt) throw invalidTransition(await this.prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } }));
    const mismatch = (current: number) =>
      new DomainError(409, 'QUESTION_INDEX_MISMATCH', 'Esta questão não está mais disponível', { currentIndex: current + 1 });
    if (questionIndex !== session.currentIndex + 1) throw mismatch(session.currentIndex);

    const ref = (session.questions as unknown as SessionQuestion[])[session.currentIndex]!;
    if (!ref.optionOrder.includes(optionId as string)) {
      throw new DomainError(400, 'VALIDATION_FAILED', 'Dados inválidos', { fields: [{ field: 'optionId', code: 'INVALID_OPTION' }] });
    }
    const question = await this.prisma.question.findUniqueOrThrow({ where: { id_version: { id: ref.questionId, version: ref.version } } });
    const correct = optionId === (question.content as unknown as QuestionContent).answer;

    if (!(await this.advance(session, { optionId: optionId as string, correct, expired: false }, now))) {
      const fresh = await this.lastSession(attempt.id);
      throw mismatch(fresh?.currentIndex ?? session.currentIndex);
    }
    await this.flagQuickAnswer(attempt.id, session.currentIndex + 1, now);
    return this.view(await this.prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } }), locale, now);
  }

  /** INT-06: sinal informativo; se falhar, a resposta já gravada não é desfeita. */
  private async flagQuickAnswer(attemptId: string, questionIndex: number, answeredAt: Date) {
    try {
      await this.integrity.recordQuickAnswer(attemptId, questionIndex, answeredAt);
    } catch (error) {
      this.logger.error(`falha ao registrar sinal de resposta rápida: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Grava a resposta da questão atual e passa para a próxima, ou encerra na 15ª.
   * `deadlineVersion` muda a cada avanço: quem leu uma versão antiga não grava nada (devolve false).
   */
  private async advance(session: TheorySession, answer: Omit<SessionAnswer, 'index' | 'answeredAt'>, at: Date): Promise<boolean> {
    const answers = [...(session.answers as unknown as SessionAnswer[]), { index: session.currentIndex + 1, ...answer, answeredAt: at.toISOString() }];
    const done = answers.length === THEORY_QUESTION_COUNT;
    const score = scoreTheory(answers);
    const nextDeadline = new Date(at.getTime() + this.questionMs);
    const ok = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.theorySession.updateMany({
        where: { id: session.id, deadlineVersion: session.deadlineVersion, finishedAt: null },
        data: done
          ? { answers: json(answers), score, finishedAt: at, questionDeadlineAt: null, deadlineVersion: { increment: 1 } }
          : {
              answers: json(answers),
              currentIndex: { increment: 1 },
              questionDeadlineAt: nextDeadline,
              deadlineVersion: { increment: 1 },
            },
      });
      if (updated.count !== 1) return false;
      if (done) await this.finish(tx, session, score, at);
      return true;
    });
    if (ok) await this.unschedule(session.id, session.deadlineVersion);
    // Prazos já vencidos não precisam de job: o laço de expireDue segue vencendo.
    if (ok && !done && nextDeadline.getTime() > Date.now()) await this.schedule(session, session.deadlineVersion + 1, nextDeadline);
    return ok;
  }

  /** THEO-08/09: 60+ vai para CHALLENGE; abaixo, ATT-06 (refazer) ou ATT-07 (FAILED com carência). */
  private async finish(tx: Prisma.TransactionClient, session: TheorySession, score: number, now: Date) {
    const where = { id: session.attemptId, status: 'THEORY' as const };
    if (score >= PASS_MARK) {
      const next = transition({ status: 'THEORY' }, 'THEORY_PASSED');
      if (!next.ok) return;
      const { count } = await tx.attempt.updateMany({ where, data: { status: next.state.status, theoryScore: score } });
      // VER-09: só a aprovação vira evento; só `score` é público (verification/domain/evidence.ts).
      if (count === 1) await tx.timelineEvent.create({ data: { attemptId: session.attemptId, kind: 'THEORY_DONE', at: now, data: { score } } });
      return;
    }
    const failure = registerStageFailure('THEORY', session.tryNumber, timing(this.config.demoMode), now);
    if (failure.outcome === 'RETRY') {
      await tx.attempt.updateMany({ where, data: { theoryScore: score } });
      return;
    }
    const attempt = await tx.attempt.update({ where: { id: session.attemptId }, data: { status: 'FAILED', theoryScore: score, endedAt: now } });
    await tx.user.update({ where: { id: attempt.userId }, data: { cooldownUntil: failure.cooldownUntil } });
  }

  private async view(attempt: Attempt, locale: Locale, now: Date) {
    const session = await this.lastSession(attempt.id);
    const base = { tryNumber: session?.tryNumber ?? 0, maxTries: MAX_STAGE_TRIES, totalQuestions: THEORY_QUESTION_COUNT };
    if (!session) {
      return { status: 'NOT_STARTED', ...base, answeredCount: 0, current: null, lastExpiredIndex: null, result: null, serverTime: now.toISOString() };
    }
    const answers = session.answers as unknown as SessionAnswer[];
    const last = answers[answers.length - 1];
    const common = { ...base, answeredCount: answers.length, lastExpiredIndex: last?.expired ? last.index : null };

    if (!session.finishedAt) {
      const ref = (session.questions as unknown as SessionQuestion[])[session.currentIndex]!;
      const question = await this.prisma.question.findUniqueOrThrow({ where: { id_version: { id: ref.questionId, version: ref.version } } });
      const content = question.content as unknown as QuestionContent;
      const texts = new Map(content.options.map((o) => [o.id, o.text[locale]]));
      // Só id e texto: a alternativa correta (`content.answer`) nunca sai daqui (THEO-11).
      const current = {
        index: session.currentIndex + 1,
        prompt: content.prompt[locale],
        options: ref.optionOrder.map((id) => ({ id, text: texts.get(id)! })),
        deadlineAt: session.questionDeadlineAt!.toISOString(),
      };
      return { status: 'IN_PROGRESS', ...common, current, result: null, serverTime: now.toISOString() };
    }

    const score = session.score ?? 0;
    const passed = score >= PASS_MARK;
    const outcome = passed ? 'ADVANCED' : session.tryNumber < MAX_STAGE_TRIES ? 'RETRY_AVAILABLE' : 'ATTEMPT_FAILED';
    const status = passed ? 'PASSED' : outcome === 'RETRY_AVAILABLE' ? 'RETRY_AVAILABLE' : 'FAILED';
    const cooldownUntil =
      outcome === 'ATTEMPT_FAILED' ? ((await this.prisma.user.findUnique({ where: { id: attempt.userId } }))?.cooldownUntil?.toISOString() ?? null) : null;
    const correctCount = answers.filter((a) => a.correct).length;
    return {
      status,
      ...common,
      current: null,
      result: { score, correctCount, total: THEORY_QUESTION_COUNT, passed, outcome, cooldownUntil },
      serverTime: now.toISOString(),
    };
  }
}
