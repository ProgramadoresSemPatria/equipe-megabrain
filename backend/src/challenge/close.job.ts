import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { transition } from '../attempts/domain/attempt-state';
import { GithubService } from '../github/github.service';
import { decryptToken } from '../github/token-crypto';
import { IntegrityService } from '../integrity/integrity.service';
import { type AttemptJob, JobsService } from '../jobs/jobs.service';
import { CHALLENGE_CLOSE_QUEUE, DEADLINE_CHALLENGE_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import { AnalysisService } from '../review/analysis.service';
import type { Locale } from '../review/domain/review';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { concentration, finalShaOf } from './domain/close';
import { EvaluateStepJob } from './evaluate-step.job';

export interface CloseJobData extends AttemptJob {
  runId: string;
  reason: 'FINISHED' | 'DEADLINE';
  /** Só no job de prazo: se o prazo mudou depois do agendamento, o job não faz nada. */
  version?: number;
  locale?: Locale;
}

/** Encerramento do desafio (CHAL-17, INT-02): por "Finalizar" ou pelo prazo, e só uma vez. */
@Injectable()
export class CloseJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(CloseJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly evaluator: EvaluateStepJob,
    private readonly integrity: IntegrityService,
    private readonly analysis: AnalysisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap() {
    const polling = { pollingIntervalSeconds: 1 };
    await this.jobs.work<CloseJobData>(CHALLENGE_CLOSE_QUEUE, 'GITHUB_UNAVAILABLE', (data) => this.close(data), polling);
    await this.jobs.work<CloseJobData>(DEADLINE_CHALLENGE_QUEUE, 'DEADLINE_JOB_FAILED', (data) => this.close(data), polling);
  }

  /** Idempotente: um desafio já fechado, ou um prazo que mudou, não faz nada. */
  async close({ runId, reason, version, locale, retry }: CloseJobData, now = new Date()): Promise<void> {
    const run = await this.prisma.challengeRun.findUnique({ where: { id: runId }, include: { attempt: { include: { user: { include: { github: true } } } } } });
    if (!run) return;
    if (run.closedAt) {
      // Retry do job que fechou o desafio mas falhou ao enfileirar a análise: sem isto a tentativa ficaria parada em ANALYZING.
      if ((retry ?? 0) > 0 && run.attempt.status === 'ANALYZING') await this.analysis.enqueue(run.attemptId, locale);
      return;
    }
    if (run.attempt.status !== 'CHALLENGE' || (version !== undefined && version !== run.deadlineVersion)) return;

    // CHAL-25: um pipeline que já terminou ainda conta, desde que o push tenha sido recebido no prazo.
    const waiting = await this.prisma.stepSubmission.findMany({ where: { challengeRunId: run.id, status: { in: ['PENDING_PIPELINE', 'PIPELINE_NOT_FOUND'] } } });
    for (const submission of waiting) {
      // O encerramento não espera o GitHub: um envio que não deu para avaliar agora fica como está.
      await this.evaluator.evaluate(submission.id, now).catch((error: unknown) => this.logger.warn(`envio ${submission.id} não avaliado no encerramento: ${error instanceof Error ? error.message : String(error)}`));
    }

    const [pushes, accepted] = await Promise.all([
      this.prisma.push.findMany({ where: { challengeRunId: run.id } }),
      this.prisma.stepSubmission.findFirst({ where: { challengeRunId: run.id, status: 'ACCEPTED' }, orderBy: { createdAt: 'desc' } }),
    ]);
    const finalSha = finalShaOf(pushes, accepted?.sha ?? null);

    const next = transition({ status: 'CHALLENGE' }, 'CHALLENGE_CLOSED');
    if (!next.ok) return;
    const closed = await this.prisma.$transaction(async (tx) => {
      const marked = await tx.challengeRun.updateMany({ where: { id: run.id, closedAt: null }, data: { closedAt: now, finalSha, deadlineVersion: { increment: 1 } } });
      if (marked.count !== 1) return false;
      await tx.attempt.updateMany({ where: { id: run.attemptId, status: 'CHALLENGE' }, data: { status: next.state.status } });
      const stepsDone = (await tx.challengeRun.findUniqueOrThrow({ where: { id: run.id } })).stepsDone;
      await tx.timelineEvent.create({ data: { attemptId: run.attemptId, kind: 'CHALLENGE_CLOSED', at: now, data: { reason, finalSha, stepsDone } } });
      return true;
    });
    if (!closed) return;
    // Só quem fechou o desafio grava o sinal: "Finalizar" e o prazo juntos não duplicam o sinal nem o alerta.
    await this.signalConcentratedCommit(run, finalSha);
    await this.analysis.enqueue(run.attemptId, locale);
  }

  /** INT-02: só sinaliza, nunca muda nota. Falha do GitHub não impede o encerramento: o sinal fica sem registrar, com alerta. */
  private async signalConcentratedCommit(run: { id: string; attemptId: string; repoOwner: string | null; repoName: string | null; baseSha: string | null; attempt: { user: { github: { tokenEncrypted: Uint8Array } | null } } }, finalSha: string | null) {
    const account = run.attempt.user.github;
    if (!finalSha || !run.repoOwner || !run.repoName || !run.baseSha || !account) return;
    try {
      const token = decryptToken(account.tokenEncrypted, this.config.github.tokenKey);
      const result = concentration(await this.github.commitLineCounts(token, run.repoOwner, run.repoName, run.baseSha, finalSha));
      if (result.concentrated) await this.integrity.recordConcentratedCommit(run.attemptId, { sha: finalSha, percent: Math.round(result.percent) });
    } catch (error) {
      this.logger.warn(`INT-02 não calculado para ${run.id}: ${error instanceof Error ? error.message : String(error)}`);
      await this.prisma.adminAlert.create({ data: { attemptId: run.attemptId, kind: 'GITHUB_UNAVAILABLE', message: 'Sinal de commit concentrado (INT-02) não calculado: GitHub indisponível' } });
    }
  }
}
