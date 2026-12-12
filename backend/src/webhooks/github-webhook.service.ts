import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { decryptToken } from '../github/token-crypto';
import { JobsService } from '../jobs/jobs.service';
import { CHALLENGE_EVALUATE_STEP_QUEUE, CHALLENGE_RECORD_PIPELINE_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import type { EvaluateStepJobData } from '../challenge/evaluate-step.job';
import type { RecordPipelineJobData } from '../challenge/record-pipeline.job';
import { defaultBranchSha, repoOf, verifySignature, type PushPayload } from './domain/push';

const invalidSignature = () => new DomainError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Assinatura do webhook inválida');

/** Webhook do repositório do candidato (CHAL-08). A autenticidade vem do segredo HMAC de cada repositório. */
@Injectable()
export class GithubWebhookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async receive(event: string | undefined, rawBody: Buffer | undefined, signature: string | undefined, payload: PushPayload | undefined): Promise<void> {
    const repo = repoOf(payload);
    const run = repo && (await this.prisma.challengeRun.findFirst({
      where: { repoOwner: { equals: repo.owner, mode: 'insensitive' }, repoName: { equals: repo.name, mode: 'insensitive' } },
    }));
    // Repositório desconhecido e assinatura errada saem iguais: o endpoint não diz quais repositórios existem.
    if (!run?.webhookSecretEnc || !rawBody || !verifySignature(decryptToken(run.webhookSecretEnc, this.config.github.tokenKey), rawBody, signature)) {
      throw invalidSignature();
    }
    if (event === 'workflow_run') return this.reevaluate(run.id, run.attemptId, payload as WorkflowRunPayload);
    // `ping` e os demais eventos são aceitos e ignorados.
    if (event !== 'push') return;

    const sha = defaultBranchSha(payload!);
    if (!sha) return;
    // O horário é o do servidor, nunca o do payload (CHAL-08). Reentrega do mesmo push mantém o primeiro horário.
    const known = await this.prisma.push.findFirst({ where: { challengeRunId: run.id, sha } });
    if (known) return;
    const receivedAt = new Date();
    const afterDeadline = Boolean(run.closedAt) || Boolean(run.deadlineAt && receivedAt > run.deadlineAt);
    await this.prisma.push.create({ data: { challengeRunId: run.id, sha, receivedAt, afterDeadline } });
  }

  /**
   * CHAL-11: o run do pipeline mudou. O payload só avisa que vale olhar; o resultado vem da API do GitHub (CHAL-12),
   * nunca daqui. Pede a gravação do `lastPush.pipeline` (informativo) a cada mudança e, quando o run termina,
   * reavalia os envios ainda em espera (ou sem run há mais de 10 min) daquele SHA.
   */
  private async reevaluate(challengeRunId: string, attemptId: string, payload: WorkflowRunPayload): Promise<void> {
    const sha = payload.workflow_run?.head_sha;
    if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return;
    if (payload.action === 'requested' || payload.action === 'in_progress' || payload.action === 'completed') {
      await this.jobs.send<RecordPipelineJobData>(CHALLENGE_RECORD_PIPELINE_QUEUE, { attemptId, challengeRunId, sha });
    }
    if (payload.action !== 'completed') return;
    const waiting = await this.prisma.stepSubmission.findMany({ where: { challengeRunId, sha, status: { in: ['PENDING_PIPELINE', 'PIPELINE_NOT_FOUND'] } } });
    for (const submission of waiting) {
      await this.jobs.send<EvaluateStepJobData>(CHALLENGE_EVALUATE_STEP_QUEUE, { attemptId, submissionId: submission.id });
    }
  }
}

interface WorkflowRunPayload extends PushPayload {
  action?: unknown;
  workflow_run?: { head_sha?: unknown };
}
