import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { isLoopbackUrl } from '../config/domain/public-url';
import { timing } from '../config/domain/timing';
import { GithubApiError } from '../github/github-error';
import { GithubService } from '../github/github.service';
import { decryptToken, encryptToken } from '../github/token-crypto';
import { JobsService } from '../jobs/jobs.service';
import { CHALLENGE_PROVISION_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import { loadChallengeContent } from '../review/challenge-content';
import { scheduleChallengeDeadline } from './challenge-deadlines';
import type { ProvisionJobData } from './challenge.service';
import { buildConfig, encodeProvisionError, fillSteps, repoNameFor, type ProvisionErrorCode } from './domain/provision';

type ProvisionStep = 'REPO' | 'CONFIG' | 'WEBHOOK';

const STEP_ERROR: Record<ProvisionStep, ProvisionErrorCode> = {
  REPO: 'GITHUB_REPO_CREATE_FAILED',
  CONFIG: 'GITHUB_CONFIG_COMMIT_FAILED',
  WEBHOOK: 'GITHUB_WEBHOOK_CREATE_FAILED',
};

/** O template acabou de ser copiado: o GitHub pode levar alguns segundos para ter a branch. */
const retryable = (step: ProvisionStep, error: GithubApiError) => error.retryable || (step === 'CONFIG' && error.kind === 'NOT_FOUND');

/**
 * Job `challenge.provision` (CHAL-02..06). Cada passo grava o que fez, então refazer o job (retry do
 * GitHub, "tentar de novo") continua de onde parou e nunca cria um segundo repositório ou webhook.
 * O prazo de 1 h só começa quando repositório, configuração e webhook estão prontos (CHAL-05).
 */
@Injectable()
export class ProvisionJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProvisionJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap() {
    // O alerta só vale para falha inesperada; falha do GitHub vira PROVISION_FAILED e não pausa (CHAL-06).
    await this.jobs.work<ProvisionJobData>(CHALLENGE_PROVISION_QUEUE, 'GITHUB_UNAVAILABLE', (data) => this.provision(data), { pollingIntervalSeconds: 1 });
  }

  async provision(data: ProvisionJobData): Promise<void> {
    const run = await this.prisma.challengeRun.findUnique({
      where: { id: data.runId },
      include: { attempt: { include: { user: { include: { github: true } } } } },
    });
    if (!run || run.closedAt || run.provisionStatus !== 'PENDING' || run.attempt.status !== 'CHALLENGE') return;
    const account = run.attempt.user.github;
    if (!account) throw new Error(`Usuário ${run.attempt.userId} sem GitHub conectado`);

    let step: ProvisionStep = 'REPO';
    try {
      await this.createAll(run, account, (s) => (step = s));
    } catch (error) {
      const github = error instanceof GithubApiError ? error : null;
      if ((!github || retryable(step, github)) && (data.retry ?? 0) < this.config.jobsRetryDelaysSeconds.length) {
        // O JobsService repete só o que diz `retryable`; o 404 da branch recém-criada é o caso em que o job sabe mais que o erro cru.
        throw github && !github.retryable ? new GithubApiError(github.message, github.kind, github.status, true) : error;
      }
      if (!github) this.logger.error(error);
      // Esgotado o retry de falha transitória, ou erro que não muda sozinho (422, 404, 401): o candidato decide tentar de novo.
      const code = github && !retryable(step, github) ? STEP_ERROR[step] : 'GITHUB_UNAVAILABLE';
      const message = github?.message ?? 'Erro inesperado ao criar o repositório';
      await this.prisma.challengeRun.updateMany({ where: { id: run.id, provisionStatus: 'PENDING' }, data: { provisionStatus: 'FAILED', provisionError: encodeProvisionError(code, message) } });
    }
  }

  private async createAll(
    run: NonNullable<Awaited<ReturnType<ProvisionJob['load']>>>,
    account: { login: string; tokenEncrypted: Uint8Array },
    mark: (step: ProvisionStep) => void,
  ) {
    const { tokenKey } = this.config.github;
    const token = decryptToken(account.tokenEncrypted, tokenKey);
    const content = loadChallengeContent(run.attempt.track);
    const variant = content.variants.find((v) => v.id === run.variant);
    if (!variant) throw new Error(`Variante ${run.variant} não existe em content/${content.dir}`);
    let { repoOwner, repoName, repoUrl, baseSha, webhookId } = run;

    mark('REPO');
    if (!repoOwner || !repoName || !repoUrl) {
      const created = await this.github.createRepoFromTemplate(token, { owner: this.config.challenge.templateOwner, repo: `skillproof-template-${content.dir}` }, repoNameFor(content.dir, run.seed));
      ({ owner: repoOwner, name: repoName, url: repoUrl } = created);
      await this.prisma.challengeRun.update({ where: { id: run.id }, data: { repoOwner, repoName, repoUrl } });
    }

    mark('CONFIG');
    if (!baseSha) {
      const head = await this.github.getDefaultBranchHead(token, repoOwner, repoName);
      const [templateConfig, templateSteps] = await Promise.all(['skillproof.config.json', 'STEPS.md'].map((path) => this.github.readFile(token, repoOwner!, repoName!, head.sha, path)));
      // O commit de configuração é a única escrita no repositório do candidato (CHAL-20); o SHA dele é a base do compare (CHAL-10).
      baseSha = await this.github.commitFiles(
        token,
        repoOwner,
        repoName,
        head.branch,
        [
          { path: 'skillproof.config.json', content: buildConfig(templateConfig!, variant, run.seed) },
          { path: 'STEPS.md', content: fillSteps(templateSteps!, variant, run.seed) },
        ],
        'chore: configurar o desafio SkillProof',
      );
      await this.prisma.challengeRun.update({ where: { id: run.id }, data: { baseSha } });
    }

    mark('WEBHOOK');
    if (webhookId === null && isLoopbackUrl(this.config.challenge.publicApiUrl)) {
      // Só em dev: o GitHub recusa webhook para localhost (422). Sem ele, o envio resolve o SHA pela branch (CHAL-21).
      this.logger.warn(`PUBLIC_API_URL (${this.config.challenge.publicApiUrl}) não é pública: webhook não criado; use um túnel para receber os pushes`);
    } else if (webhookId === null) {
      const secret = randomBytes(32).toString('hex');
      webhookId = BigInt(await this.github.createWebhook(token, repoOwner, repoName, { url: `${this.config.challenge.publicApiUrl}/webhooks/github`, secret }));
      await this.prisma.challengeRun.update({ where: { id: run.id }, data: { webhookId, webhookSecretEnc: encryptToken(secret, tokenKey) } });
    }

    // CHAL-05: o relógio de 1 h começa agora, com tudo pronto.
    const now = new Date();
    const deadlineAt = new Date(now.getTime() + timing(this.config.demoMode).challengeMs);
    const scheduled = await this.prisma.$transaction(async (tx) => {
      const ready = await tx.challengeRun.updateMany({
        where: { id: run.id, provisionStatus: 'PENDING' },
        data: { provisionStatus: 'READY', provisionError: null, deadlineAt, deadlineVersion: { increment: 1 } },
      });
      if (ready.count !== 1) return null;
      await tx.timelineEvent.create({ data: { attemptId: run.attemptId, kind: 'REPO_CREATED', at: now, data: { repoUrl } } });
      return tx.challengeRun.findUniqueOrThrow({ where: { id: run.id } });
    });
    if (scheduled) await scheduleChallengeDeadline(this.jobs, { id: scheduled.id, attemptId: scheduled.attemptId, deadlineVersion: scheduled.deadlineVersion, deadlineAt });
  }

  private load(id: string) {
    return this.prisma.challengeRun.findUnique({ where: { id }, include: { attempt: true } });
  }
}
