import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type Attempt, type ChallengeRun, type CodeReview, type DefenseSession } from '@prisma/client';
import { AI_CLIENT } from '../ai-client/ai-client.module';
import { unwrapAi } from '../ai-client/call';
import type { AiClient, AiSchemas } from '../ai-client/client';
import { LlmBudgetService } from '../ai-client/llm-budget.service';
import { transition } from '../attempts/domain/attempt-state';
import { MAX_STAGE_TRIES, registerStageFailure } from '../attempts/domain/stage-tries';
import { currentAttempt } from '../attempts/user-state';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { timing } from '../config/domain/timing';
import { type AttemptJob, JobsService } from '../jobs/jobs.service';
import { ANALYSIS_QUEUE } from '../jobs/queues';
import { scheduleDefenseStart } from '../defense/defense-deadlines';
import { PrismaService } from '../prisma/prisma.service';
import { PASS_MARK, challengeScore } from '../results/domain/scores';
import { allowedPaths, loadChallengeContent, statementFor } from './challenge-content';
import { CodeFilesService } from './code-files.service';
import { EMPTY_REVIEW, type Locale, type ReviewResult, assertReviewConsistent, reviewSummary, toStoredCriteria } from './domain/review';
import { storedCriteriaOf } from './stored-review';

export interface AnalysisJobData extends AttemptJob {
  /** Idioma das justificativas da IA; o web manda o do navegador ao fechar o desafio. Padrão: `pt`. */
  locale?: Locale;
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

interface TestResult {
  name: string;
  passed: boolean;
}

/** Revisão do código pela IA (REV-01..06) e a decisão da etapa do desafio. */
@Injectable()
export class AnalysisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly budget: LlmBudgetService,
    private readonly code: CodeFilesService,
    @Inject(AI_CLIENT) private readonly ai: AiClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Chamado ao entrar em `ANALYZING` (fechamento do desafio, T43) e na retomada pelo admin. */
  enqueue(attemptId: string, locale?: Locale) {
    return this.jobs.send<AnalysisJobData>(ANALYSIS_QUEUE, { attemptId, ...(locale && { locale }) });
  }

  /** Job `analysis.run`: idempotente; uma revisão já gravada não chama a IA de novo. */
  async run({ attemptId, locale = 'pt' }: AnalysisJobData): Promise<void> {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    if (attempt?.status !== 'ANALYZING') return;
    const run = await this.prisma.challengeRun.findFirst({ where: { attemptId }, orderBy: { tryNumber: 'desc' }, include: { review: true } });
    if (!run) throw new Error(`Tentativa ${attemptId} em ANALYZING sem ChallengeRun`);

    let review = run.review;
    if (!review && run.finalSha) {
      if (!(await this.budget.allow(attemptId, 'review'))) return;
      review = await this.review(attempt, run, locale);
    }
    await this.decide(attempt, run, review?.score ?? 0);
  }

  private async review(attempt: Attempt, run: ChallengeRun, locale: Locale): Promise<CodeReview> {
    if (!run.repoOwner || !run.repoName || !run.finalSha) throw new Error(`ChallengeRun ${run.id} sem repositório ou SHA final`);
    const content = loadChallengeContent(attempt.track);
    const files = await this.code.load({ owner: run.repoOwner, name: run.repoName, sha: run.finalSha });
    if (files.length === 0) throw new Error(`Nenhum arquivo de código em ${run.repoOwner}/${run.repoName}@${run.finalSha}`);

    const body: AiSchemas['ReviewRequest'] = {
      track: attempt.track,
      locale,
      statement: statementFor(content, locale),
      rubric: {
        trackCriterion: {
          label: content.trackCriterion.label[locale],
          description: content.trackCriterion.description[locale],
          levels: content.trackCriterion.levels.map((l) => ({ minScore: l.minScore, description: l.description[locale] })),
        },
      },
      seed: run.seed,
      files,
      allowedPaths: allowedPaths(content),
      testResults: await this.testResults(run.id),
    };
    const result = await unwrapAi(this.ai.POST('/v1/review', { body }));
    // O custo já foi pago, mesmo que a resposta seja recusada abaixo: conta antes de validar.
    await this.budget.record(attempt.id, result.usage);
    assertReviewConsistent(result as ReviewResult);

    const stored = toStoredCriteria(result as ReviewResult, content.trackCriterion.label);
    try {
      return await this.prisma.codeReview.create({
        data: {
          challengeRunId: run.id,
          score: result.score,
          criteria: json(stored),
          investigationPoints: json(result.investigationPoints),
          omittedFiles: json(result.omittedFiles),
          model: result.usage.model,
        },
      });
    } catch (error) {
      // Dois jobs da mesma tentativa: vale a revisão que chegou primeiro.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.prisma.codeReview.findUniqueOrThrow({ where: { challengeRunId: run.id } });
      }
      throw error;
    }
  }

  /** Resultado dos testes por etapa no SHA final: o último envio de cada etapa que guardou os testes. */
  private async testResults(challengeRunId: string): Promise<AiSchemas['ReviewRequest']['testResults']> {
    const submissions = await this.prisma.stepSubmission.findMany({ where: { challengeRunId, testResults: { not: Prisma.DbNull } }, orderBy: { createdAt: 'desc' } });
    return [1, 2, 3].flatMap((step) => {
      const last = submissions.find((s) => s.step === step);
      return last ? [{ step, tests: last.testResults as unknown as TestResult[] }] : [];
    });
  }

  /** REV-04/REV-05: nota do desafio = testes (20 por etapa) + revisão (0-40). Passou, defesa; senão ATT-06/ATT-07. */
  private async decide(attempt: Attempt, run: ChallengeRun, reviewScore: number): Promise<void> {
    const score = challengeScore(run.stepsDone, reviewScore);
    const now = new Date();
    const where = { id: attempt.id, status: 'ANALYZING' as const };
    const t = timing(this.config.demoMode);

    let unlocked: DefenseSession | null = null;
    await this.prisma.$transaction(async (tx) => {
      if (score >= PASS_MARK) {
        const next = transition({ status: 'ANALYZING' }, 'ANALYSIS_PASSED');
        if (!next.ok) return;
        const moved = await tx.attempt.updateMany({ where, data: { status: next.state.status, challengeScore: score } });
        if (moved.count !== 1) return;
        // Abre a janela de 24 h para iniciar a defesa (DEF-01).
        unlocked = await tx.defenseSession.create({
          data: {
            attemptId: attempt.id,
            tryNumber: 1,
            unlockedAt: now,
            startDeadlineAt: new Date(now.getTime() + t.defenseStartMs),
            totalQuestions: t.defenseQuestions,
            turns: [],
          },
        });
        return;
      }
      const failure = registerStageFailure('CHALLENGE', run.tryNumber, t, now);
      if (failure.outcome === 'RETRY') {
        const next = transition({ status: 'ANALYZING' }, 'RETRY_STAGE');
        if (next.ok) await tx.attempt.updateMany({ where, data: { status: next.state.status, challengeScore: score } });
        return;
      }
      const failed = await tx.attempt.updateMany({ where, data: { status: 'FAILED', challengeScore: score, endedAt: now } });
      if (failed.count === 1) await tx.user.update({ where: { id: attempt.userId }, data: { cooldownUntil: failure.cooldownUntil } });
    });
    if (unlocked) await scheduleDefenseStart(this.jobs, unlocked);
  }

  /**
   * GET /analysis: da última tentativa do desafio fechada (a que o candidato refaz mostra a anterior até fechar a nova).
   * `status` é o da análise, não o da tentativa: `DONE` vale enquanto a tentativa avança (defesa, resultado), e `PAUSED`
   * só quando a pausa veio da própria análise. O estado da tentativa vai em `attemptStatus` e `pausedFrom`.
   */
  async state(userId: string, locale: Locale) {
    const attempt = await currentAttempt(this.prisma, userId);
    if (!attempt) throw new DomainError(404, 'NO_ACTIVE_ATTEMPT', 'Nenhuma tentativa');
    const run = await this.prisma.challengeRun.findFirst({ where: { attemptId: attempt.id, closedAt: { not: null } }, orderBy: { tryNumber: 'desc' }, include: { review: true } });
    if (!run?.closedAt) throw new DomainError(409, 'STAGE_NOT_AVAILABLE', 'Etapa ainda não liberada', { status: attempt.status });

    const base = { attemptStatus: attempt.status, pausedFrom: attempt.pausedFrom, finalSha: run.finalSha, startedAt: run.closedAt.toISOString() };
    if (attempt.status === 'PAUSED' && attempt.pausedFrom === 'ANALYZING') return { status: 'PAUSED', ...base, result: null };
    if (attempt.status === 'ANALYZING') return { status: 'RUNNING', ...base, result: null };

    const reviewScore = run.review?.score ?? 0;
    const challenge = challengeScore(run.stepsDone, reviewScore);
    const passed = challenge >= PASS_MARK;
    const stored = run.review ? storedCriteriaOf(run.review) : EMPTY_REVIEW;
    return {
      status: 'DONE',
      ...base,
      result: {
        testsScore: challengeScore(run.stepsDone, 0),
        reviewScore,
        challengeScore: challenge,
        passed,
        outcome: passed ? 'ADVANCED' : run.tryNumber < MAX_STAGE_TRIES ? 'RETRY_AVAILABLE' : 'ATTEMPT_FAILED',
        review: reviewSummary(reviewScore, stored, locale),
      },
    };
  }
}
