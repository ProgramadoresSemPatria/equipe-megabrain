import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { GithubApiError } from '../github/github-error';
import { GithubService } from '../github/github.service';
import { decryptToken } from '../github/token-crypto';
import type { AttemptJob } from '../jobs/jobs.service';
import { JobsService } from '../jobs/jobs.service';
import { CHALLENGE_RECORD_PIPELINE_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import { loadChallengeContent } from '../review/challenge-content';
import { pipelineFromGithub, type PipelineView } from './domain/pipeline';

export interface RecordPipelineJobData extends AttemptJob {
  challengeRunId: string;
  sha: string;
}

/**
 * Job `challenge.record-pipeline`: grava em `Push.pipeline` o que o `grade.yml` do SHA mostra (`lastPush.pipeline`).
 * Só informativo (CHAL-12, AD-003): o run e o artefato vêm da API do GitHub com o token do dono do repositório, nunca do
 * payload do webhook, e nada aqui toca etapa, nota ou prazo. Idempotente: repetir o job relê o GitHub e grava o mesmo.
 * Uma falha do GitHub não pausa a tentativa (não é decisão de nota): fica o dado anterior e o próximo `workflow_run` atualiza.
 */
@Injectable()
export class RecordPipelineJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(RecordPipelineJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap() {
    await this.jobs.work<RecordPipelineJobData>(CHALLENGE_RECORD_PIPELINE_QUEUE, 'GITHUB_UNAVAILABLE', (data) => this.record(data.challengeRunId, data.sha), { pollingIntervalSeconds: 1 });
  }

  async record(challengeRunId: string, sha: string): Promise<void> {
    const push = await this.prisma.push.findFirst({
      where: { challengeRunId, sha },
      include: { challengeRun: { include: { attempt: { include: { user: { include: { github: true } } } } } } },
    });
    const run = push?.challengeRun;
    const account = run?.attempt.user.github;
    if (!push || !run?.repoOwner || !run.repoName || !account) return;

    // O horário da leitura vale como versão: uma leitura mais antiga que chega depois não sobrescreve a mais nova.
    const readAt = new Date();
    const token = decryptToken(account.tokenEncrypted, this.config.github.tokenKey);
    const { repoOwner: owner, repoName: repo } = run;
    const content = loadChallengeContent(run.attempt.track);
    let view: PipelineView;
    try {
      const ghRun = await this.github.findGradeRun(token, owner, repo, sha);
      const done = ghRun?.status === 'completed' && (ghRun.conclusion === 'success' || ghRun.conclusion === 'failure');
      const results = ghRun && done ? await this.github.readResults(token, owner, repo, ghRun.id) : null;
      view = pipelineFromGithub({ sha, run: ghRun, results, steps: content.steps });
    } catch (error) {
      if (error instanceof GithubApiError && error.kind === 'NOT_FOUND') view = { status: 'NOT_FOUND', steps: [] };
      else {
        this.logger.warn(`pipeline do push ${push.id} não atualizado: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
    }
    await this.prisma.push.updateMany({
      where: { id: push.id, OR: [{ pipelineCheckedAt: null }, { pipelineCheckedAt: { lt: readAt } }] },
      data: { pipeline: view as unknown as Prisma.InputJsonValue, pipelineCheckedAt: readAt },
    });
  }
}
