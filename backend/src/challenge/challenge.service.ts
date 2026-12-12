import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type Attempt, type ChallengeRun } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { MAX_STAGE_TRIES } from '../attempts/domain/stage-tries';
import { pausedInfo } from '../attempts/domain/attempt-summary';
import { currentAttempt } from '../attempts/user-state';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { JobsService } from '../jobs/jobs.service';
import { CHALLENGE_CLOSE_QUEUE, CHALLENGE_EVALUATE_STEP_QUEUE, CHALLENGE_PIPELINE_TIMEOUT_QUEUE, CHALLENGE_PROVISION_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import { loadChallengeContent } from '../review/challenge-content';
import { decodeProvisionError, fillSteps, pickVariant, seedFrom } from './domain/provision';
import { PASS_MARK, POINTS_PER_STEP } from '../results/domain/scores';
import { isPipelineView, pipelineOf } from './domain/pipeline';
import { challengeStatus, stepState, submissionView } from './domain/step-submission';
import { timing } from '../config/domain/timing';
import { GithubService } from '../github/github.service';
import { decryptToken } from '../github/token-crypto';
import type { CloseJobData } from './close.job';
import type { EvaluateStepJobData } from './evaluate-step.job';
import type { Locale } from '../review/domain/review';

export interface ProvisionJobData {
  attemptId: string;
  runId: string;
  retry?: number;
}

function unavailable(attempt: Attempt): DomainError {
  if (attempt.status === 'PAUSED') return new DomainError(409, 'ATTEMPT_PAUSED', 'Tentativa pausada');
  return new DomainError(409, 'INVALID_TRANSITION', 'Ação inválida para o estado atual', { status: attempt.status });
}

/** Desafio de código: início, nova tentativa de provisão e leitura do estado (CHAL-01..06). */
@Injectable()
export class ChallengeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly github: GithubService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async attemptOf(userId: string): Promise<Attempt> {
    const attempt = await currentAttempt(this.prisma, userId);
    if (!attempt) throw new DomainError(404, 'NO_ACTIVE_ATTEMPT', 'Nenhuma tentativa');
    return attempt;
  }

  private lastRun(attemptId: string) {
    return this.prisma.challengeRun.findFirst({ where: { attemptId }, orderBy: { tryNumber: 'desc' } });
  }

  /** CHAL-01..02, CHAL-19: aceita o termo e enfileira a provisão (1ª tentativa ou refação). Idempotente enquanto a tentativa já começou. */
  async start(userId: string, body: unknown) {
    if ((body as { acceptTerms?: unknown } | undefined)?.acceptTerms !== true) {
      throw new DomainError(400, 'VALIDATION_FAILED', 'Dados inválidos', { fields: [{ field: 'acceptTerms', code: 'MUST_BE_TRUE' }] });
    }
    const attempt = await this.attemptOf(userId);
    if (attempt.status !== 'CHALLENGE') throw unavailable(attempt);
    // CHAL-01: sem GitHub conectado não há onde criar o repositório.
    if (!(await this.prisma.githubAccount.findUnique({ where: { userId } }))) {
      throw new DomainError(409, 'GITHUB_NOT_CONNECTED', 'Conecte o GitHub para iniciar o desafio');
    }

    const last = await this.lastRun(attempt.id);
    // CHAL-19: a refação só começa depois de o desafio anterior fechar e a análise liberar outra tentativa.
    if (last && (!last.closedAt || last.tryNumber >= MAX_STAGE_TRIES)) return this.state(userId);
    const tryNumber = (last?.tryNumber ?? 0) + 1;

    // Seed nova a cada tentativa; o nome do repositório usa só o começo dela, então não pode repetir o do anterior.
    let seed = seedFrom(randomBytes(4));
    while (last && seed.slice(0, 4) === last.seed.slice(0, 4)) seed = seedFrom(randomBytes(4));
    const variant = pickVariant(seed, loadChallengeContent(attempt.track).variants);
    try {
      const run = await this.prisma.$transaction(async (tx) => {
        await tx.attempt.update({ where: { id: attempt.id }, data: { challengeTries: tryNumber } });
        return tx.challengeRun.create({ data: { attemptId: attempt.id, tryNumber, seed, variant: variant.id, provisionStatus: 'PENDING' } });
      });
      await this.enqueueProvision(run);
    } catch (error) {
      // Dois cliques ao mesmo tempo: vale a corrida que chegou primeiro (unique attemptId + tryNumber).
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
    return this.state(userId);
  }

  /** CHAL-06: nova tentativa de criar repositório e webhook; não gasta tentativa da etapa. */
  async retryProvision(userId: string) {
    const attempt = await this.attemptOf(userId);
    if (attempt.status !== 'CHALLENGE') throw unavailable(attempt);
    const run = await this.lastRun(attempt.id);
    if (!run || run.closedAt || run.provisionStatus !== 'FAILED') throw unavailable(attempt);

    const reset = await this.prisma.challengeRun.updateMany({ where: { id: run.id, provisionStatus: 'FAILED' }, data: { provisionStatus: 'PENDING', provisionError: null } });
    if (reset.count === 1) await this.enqueueProvision(run);
    return this.state(userId);
  }

  /** CHAL-09: enfileira a avaliação do último push da tentativa. O corpo não leva nota nem resultado (CHAL-12). */
  async submit(userId: string, step: number) {
    const attempt = await this.attemptOf(userId);
    if (attempt.status !== 'CHALLENGE') throw unavailable(attempt);
    const run = await this.lastRun(attempt.id);
    const now = new Date();
    // Fechado, ainda sem repositório ou com o prazo vencido: não há etapa a enviar (a T41 aplica o fechamento).
    if (!run || run.closedAt || run.provisionStatus !== 'READY' || !run.deadlineAt || now > run.deadlineAt) throw unavailable(attempt);
    if (step !== run.currentStep || run.stepsDone >= step) {
      throw new DomainError(409, 'STEP_NOT_CURRENT', 'Esta etapa não está em andamento', { currentStep: run.currentStep });
    }

    const lastPush = await this.prisma.push.findFirst({ where: { challengeRunId: run.id, afterDeadline: false }, orderBy: { receivedAt: 'desc' } });
    const sha = lastPush?.sha ?? (await this.defaultBranchSha(userId, run));

    // Reenvio do mesmo SHA enquanto o pipeline ainda é esperado devolve o envio em curso: uma avaliação por envio gasta menos cota do GitHub.
    const pendingSince = new Date(now.getTime() - timing(this.config.demoMode).pipelineTimeoutMs);
    const pending = await this.prisma.stepSubmission.findFirst({ where: { challengeRunId: run.id, step, sha, status: 'PENDING_PIPELINE', createdAt: { gt: pendingSince } } });
    if (pending) return submissionView(pending, run.baseSha);

    const submission = await this.prisma.stepSubmission.create({ data: { challengeRunId: run.id, step, sha, status: 'PENDING_PIPELINE', createdAt: now } });
    const job = { attemptId: attempt.id, submissionId: submission.id };
    await this.jobs.send<EvaluateStepJobData>(CHALLENGE_EVALUATE_STEP_QUEUE, job);
    // CHAL-24: sem run 10 min depois do push (ou do envio, se não há push), o envio vira "Pipeline não encontrado".
    const firstSubmission = lastPush ? null : await this.prisma.stepSubmission.findFirst({ where: { challengeRunId: run.id, sha }, orderBy: { createdAt: 'asc' } });
    const waitsUntil = (lastPush?.receivedAt ?? firstSubmission?.createdAt ?? now).getTime() + timing(this.config.demoMode).pipelineTimeoutMs;
    await this.jobs.send<EvaluateStepJobData>(CHALLENGE_PIPELINE_TIMEOUT_QUEUE, job, { startAfter: new Date(Math.max(waitsUntil, now.getTime())) });
    return submissionView(submission, run.baseSha);
  }

  /** CHAL-17: enfileira o encerramento; pode ser chamado com etapas incompletas. */
  async finish(userId: string, locale: Locale) {
    const attempt = await this.attemptOf(userId);
    if (attempt.status !== 'CHALLENGE') throw unavailable(attempt);
    const run = await this.lastRun(attempt.id);
    if (!run || run.closedAt || run.provisionStatus !== 'READY') throw unavailable(attempt);
    await this.jobs.send<CloseJobData>(CHALLENGE_CLOSE_QUEUE, { attemptId: attempt.id, runId: run.id, reason: 'FINISHED', locale });
    return this.state(userId);
  }

  /** CHAL-21: sem nenhum push registrado (webhook apagado), o SHA vem da branch padrão do repositório. */
  private async defaultBranchSha(userId: string, run: ChallengeRun): Promise<string> {
    const account = await this.prisma.githubAccount.findUniqueOrThrow({ where: { userId } });
    const token = decryptToken(account.tokenEncrypted, this.config.github.tokenKey);
    try {
      return (await this.github.getDefaultBranchHead(token, run.repoOwner!, run.repoName!)).sha;
    } catch {
      // Sem o SHA não há o que avaliar; o candidato tenta de novo, e nada foi gasto.
      throw new DomainError(503, 'SERVICE_UNAVAILABLE', 'GitHub indisponível');
    }
  }

  private enqueueProvision(run: ChallengeRun) {
    return this.jobs.send<ProvisionJobData>(CHALLENGE_PROVISION_QUEUE, { attemptId: run.attemptId, runId: run.id });
  }

  /** CHAL-05, CHAL-11, CHAL-13: estado do desafio. Prazo vencido sem fechar enfileira o fechamento (backup do job agendado). */
  async state(userId: string, locale: Locale = 'en') {
    const attempt = await this.attemptOf(userId);
    const [run, github] = await Promise.all([this.lastRun(attempt.id), this.prisma.githubAccount.findUnique({ where: { userId } })]);
    const now = new Date();
    // ATT-09/ATT-10: pausada, `status` segue o do desafio e o cliente decide pelo `paused`.
    const paused = attempt.status === 'PAUSED';
    const effectiveStatus = paused ? (attempt.pausedFrom ?? attempt.status) : attempt.status;
    const base = { maxTries: 2, githubLogin: github?.login ?? null, pausedFrom: attempt.pausedFrom, paused: paused ? pausedInfo(attempt) : null, serverTime: now.toISOString() };
    if (!run) {
      // Antes da etapa do desafio (ainda na teoria) não há o que mostrar; pausada na etapa do desafio, vale como não iniciado.
      if (effectiveStatus !== 'CHALLENGE') throw new DomainError(409, 'STAGE_NOT_AVAILABLE', 'Etapa ainda não liberada', { status: attempt.status });
      return { ...base, status: 'NOT_STARTED', tryNumber: 0, repo: null, variant: null, deadlineAt: null, provisionError: null, currentStep: null, steps: [], lastPush: null, closed: null };
    }
    if (attempt.status === 'CHALLENGE' && !run.closedAt && run.deadlineAt && run.deadlineAt <= now) {
      // O web consulta o estado a cada poucos segundos: um fechamento por janela de 30 s, não um por consulta.
      await this.jobs.send<CloseJobData>(CHALLENGE_CLOSE_QUEUE, { attemptId: attempt.id, runId: run.id, reason: 'DEADLINE', version: run.deadlineVersion }, { singletonKey: run.id, singletonSeconds: 30 });
    }

    const [submissions, pushes, closing] = await Promise.all([
      this.prisma.stepSubmission.findMany({ where: { challengeRunId: run.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.push.findMany({ where: { challengeRunId: run.id }, orderBy: { receivedAt: 'asc' } }),
      run.closedAt ? this.prisma.timelineEvent.findFirst({ where: { attemptId: attempt.id, kind: 'CHALLENGE_CLOSED', at: run.closedAt } }) : null,
    ]);
    const status = challengeStatus({ ...run, attemptStatus: effectiveStatus, challengeScore: attempt.challengeScore }, PASS_MARK);
    const content = loadChallengeContent(attempt.track);
    const variant = pickVariant(run.seed, content.variants);
    const steps = content.steps.map((step) => {
      const own = submissions.filter((s) => s.step === step.number);
      const accepted = own.filter((s) => s.status === 'ACCEPTED').at(-1);
      const tests = (accepted?.testResults as { passed: boolean }[] | null) ?? null;
      const last = own.at(-1);
      return {
        number: step.number,
        title: step.title[locale],
        instructions: fillSteps(step.instructions[locale], variant, run.seed),
        allowedFiles: step.allowedFiles,
        state: stepState(step.number, run.stepsDone),
        acceptedSha: accepted?.sha ?? null,
        testsPassed: tests ? tests.filter((t) => t.passed).length : null,
        testsTotal: tests ? tests.length : null,
        lastSubmission: last ? submissionView(last, run.baseSha) : null,
      };
    });
    const lastPush = pushes.at(-1);
    const inTime = pushes.filter((p) => !p.afterDeadline);
    return {
      ...base,
      status,
      tryNumber: run.tryNumber,
      repo: run.repoOwner && run.repoName && run.repoUrl ? { owner: run.repoOwner, name: run.repoName, fullName: `${run.repoOwner}/${run.repoName}`, url: run.repoUrl } : null,
      variant: run.variant,
      deadlineAt: paused ? null : (run.deadlineAt?.toISOString() ?? null),
      provisionError: decodeProvisionError(run.provisionError),
      currentStep: status === 'IN_PROGRESS' ? run.currentStep : null,
      steps,
      // `pipeline` só informa, nunca decide etapa (CHAL-12): prefere o que o `workflow_run` gravou (lido da API do GitHub) e, sem isso, deriva dos envios do SHA.
      lastPush: lastPush
        ? { sha: lastPush.sha, receivedAt: lastPush.receivedAt.toISOString(), afterDeadline: lastPush.afterDeadline, pipeline: (isPipelineView(lastPush.pipeline) ? lastPush.pipeline : null) ?? pipelineOf(submissions.filter((s) => s.sha === lastPush.sha)) }
        : null,
      closed: run.closedAt
        ? {
            reason: (closing?.data as { reason?: string } | null)?.reason ?? 'DEADLINE',
            closedAt: run.closedAt.toISOString(),
            finalSha: run.finalSha,
            lastPushInTimeAt: inTime.at(-1)?.receivedAt.toISOString() ?? null,
            stepsDone: run.stepsDone,
            testsScore: Math.min(run.stepsDone, 3) * POINTS_PER_STEP,
            ignoredPushes: pushes.filter((p) => p.afterDeadline).map((p) => ({ sha: p.sha, receivedAt: p.receivedAt.toISOString() })),
          }
        : null,
    };
  }
}
