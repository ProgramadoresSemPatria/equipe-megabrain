import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { timing } from '../config/domain/timing';
import { GithubApiError } from '../github/github-error';
import { GithubService } from '../github/github.service';
import { decryptToken } from '../github/token-crypto';
import type { AttemptJob } from '../jobs/jobs.service';
import { JobsService } from '../jobs/jobs.service';
import { CHALLENGE_EVALUATE_STEP_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import { loadChallengeContent } from '../review/challenge-content';
import { outcomeOf } from './domain/step-submission';
import { judgeSubmission, type SubmissionVerdict } from './domain/submission';

export interface EvaluateStepJobData extends AttemptJob {
  submissionId: string;
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

/**
 * Job `challenge.evaluate-step` (CHAL-09..15). A nota vem só da API do GitHub (AD-003): compare, run de
 * `grade.yml` e artefato do SHA enviado, julgados por `judgeSubmission`. Nada é gravado no repositório do candidato (CHAL-20).
 */
@Injectable()
export class EvaluateStepJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(EvaluateStepJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap() {
    await this.jobs.work<EvaluateStepJobData>(CHALLENGE_EVALUATE_STEP_QUEUE, 'GITHUB_UNAVAILABLE', (data) => this.evaluate(data.submissionId), { pollingIntervalSeconds: 1 });
  }

  /** Idempotente: reavaliar um envio já decidido não faz nada; `PENDING_PIPELINE` e `PIPELINE_NOT_FOUND` podem ser decididos depois. */
  async evaluate(submissionId: string, now = new Date()): Promise<void> {
    const submission = await this.prisma.stepSubmission.findUnique({
      where: { id: submissionId },
      include: { challengeRun: { include: { attempt: { include: { user: { include: { github: true } } } } } } },
    });
    if (!submission || (submission.status !== 'PENDING_PIPELINE' && submission.status !== 'PIPELINE_NOT_FOUND')) return;
    const { challengeRun: run } = submission;
    const account = run.attempt.user.github;
    if (run.attempt.status !== 'CHALLENGE' || !run.repoOwner || !run.repoName || !run.baseSha || !run.deadlineAt || !account) return;

    const content = loadChallengeContent(run.attempt.track);
    const step = content.steps.find((s) => s.number === submission.step);
    if (!step) throw new Error(`Etapa ${submission.step} não existe em content/${content.dir}`);
    const token = decryptToken(account.tokenEncrypted, this.config.github.tokenKey);
    const { repoOwner: owner, repoName: repo } = run;

    // CHAL-10: a lista é de permissões e cumulativa: a etapa N pode tocar os arquivos das etapas 1 a N.
    const allowedFiles = [...new Set(content.steps.filter((s) => s.number <= submission.step).flatMap((s) => s.allowedFiles))];
    const push = await this.prisma.push.findFirst({ where: { challengeRunId: run.id, sha: submission.sha }, orderBy: { receivedAt: 'asc' } });
    // Sem push registrado (webhook apagado, CHAL-21), o primeiro envio do SHA é a única hora que a API conhece: reenviar não reinicia a espera (#100).
    const first = push ? null : await this.prisma.stepSubmission.findFirst({ where: { challengeRunId: run.id, sha: submission.sha }, orderBy: { createdAt: 'asc' } });
    let changedFiles: string[];
    try {
      changedFiles = await this.github.compareChangedFiles(token, owner, repo, run.baseSha, submission.sha);
    } catch (error) {
      // Repositório apagado ou SHA que sumiu num force-push: o estado do candidato, não uma falha nossa. Não repete nem alerta o admin.
      if (!(error instanceof GithubApiError && error.kind === 'NOT_FOUND')) throw error;
      await this.prisma.stepSubmission.updateMany({ where: { id: submission.id, status: submission.status }, data: { status: 'PIPELINE_NOT_FOUND', decidedAt: now } });
      return;
    }
    const input = {
      sha: submission.sha,
      changedFiles,
      allowedFiles,
      expectedTests: step.tests,
      pushReceivedAt: push?.receivedAt ?? first?.createdAt ?? submission.createdAt,
      now,
      pipelineTimeoutMs: timing(this.config.demoMode).pipelineTimeoutMs,
      deadline: run.deadlineAt,
    };

    let verdict: SubmissionVerdict = judgeSubmission(input);
    let tests: { name: string; passed: boolean }[] | null = null;
    let workflowRunId: number | null = null;
    let runCreatedAt: Date | null = null;
    if (verdict.status !== 'REJECTED_FILES' && verdict.status !== 'IGNORED_LATE') {
      const ghRun = await this.github.findGradeRun(token, owner, repo, submission.sha);
      const done = ghRun?.status === 'completed' && (ghRun.conclusion === 'success' || ghRun.conclusion === 'failure');
      const results = ghRun && done ? await this.github.readResults(token, owner, repo, ghRun.id) : null;
      tests = results?.steps.find((s) => s.step === submission.step)?.tests ?? null;
      verdict = judgeSubmission({ ...input, run: ghRun, results: results && { sha: results.sha, tests: tests ?? [] } });
      workflowRunId = ghRun?.id ?? null;
      runCreatedAt = ghRun?.createdAt ?? null;
    }
    if (verdict.status === 'REJECTED_RUN' || verdict.status === 'IGNORED_LATE') this.logger.warn(`envio ${submission.id} recusado: ${verdict.status === 'IGNORED_LATE' ? 'IGNORED_LATE' : verdict.reason}`);

    const outcome = outcomeOf(verdict, step.tests, tests);
    await this.prisma.$transaction(async (tx) => {
      // Só decide o que ainda não foi decidido: duas avaliações do mesmo envio (retry, workflow_run) não se atropelam.
      const decided = await tx.stepSubmission.updateMany({
        where: { id: submission.id, status: submission.status },
        data: {
          status: outcome.status,
          forbiddenFiles: outcome.forbiddenFiles ? json(outcome.forbiddenFiles) : undefined,
          testResults: outcome.tests ? json(outcome.tests) : undefined,
          workflowRunId: workflowRunId ?? undefined,
          runCreatedAt: runCreatedAt ?? undefined,
          runRejection: verdict.status === 'REJECTED_RUN' ? verdict.reason : verdict.status === 'IGNORED_LATE' ? 'IGNORED_LATE' : undefined,
          decidedAt: outcome.status === 'PENDING_PIPELINE' ? null : now,
        },
      });
      if (decided.count !== 1 || outcome.status !== 'ACCEPTED') return;
      // CHAL-14: libera a etapa seguinte. `stepsDone` só sobe de n-1 para n.
      const advanced = await tx.challengeRun.updateMany({
        where: { id: run.id, stepsDone: submission.step - 1 },
        data: { stepsDone: submission.step, currentStep: Math.min(submission.step + 1, 3) },
      });
      if (advanced.count === 1) {
        await tx.timelineEvent.create({ data: { attemptId: run.attemptId, kind: 'STEP_ACCEPTED', at: now, data: { step: submission.step } } });
      }
    });
  }
}
