import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module';
import type { AppConfig } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import type { ChallengeCodeSource, RepoFileEntry, RepoRef } from '../review/challenge-code-source';
import { GithubApiError } from './github-error';
import { GithubService } from './github.service';
import { decryptToken } from './token-crypto';

const TOKEN_TTL_MS = 5 * 60_000;

/** `ChallengeCodeSource` sobre o Octokit (REV-01): lê o código do SHA final com o token do dono do repositório. */
@Injectable()
export class GithubCodeSource implements ChallengeCodeSource {
  // Uma revisão lê dezenas de arquivos do mesmo repositório: o token é resolvido uma vez por repositório.
  // shortcut: cache em memória por réplica, sem invalidar quando o usuário reconecta o GitHub (vence em 5 min), subir quando houver mais de uma réplica ou a troca de token precisar valer na hora.
  private readonly tokens = new Map<string, { token: string; expiresAt: number }>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
  ) {}

  async listFiles(ref: RepoRef): Promise<RepoFileEntry[]> {
    return this.github.listTree(await this.token(ref), ref.owner, ref.name, ref.sha);
  }

  async readFile(ref: RepoRef, path: string): Promise<string> {
    return this.github.readFile(await this.token(ref), ref.owner, ref.name, ref.sha, path);
  }

  private async token({ owner, name }: RepoRef): Promise<string> {
    const key = `${owner}/${name}`;
    const cached = this.tokens.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.token;

    const run = await this.prisma.challengeRun.findFirst({
      where: { repoOwner: owner, repoName: name },
      select: { attempt: { select: { user: { select: { github: { select: { tokenEncrypted: true } } } } } } },
    });
    const stored = run?.attempt.user.github?.tokenEncrypted;
    if (!stored) throw new GithubApiError(`sem token do GitHub para ${owner}/${name}`, 'UNAUTHORIZED', null, false);
    const token = decryptToken(stored, this.config.github.tokenKey);
    this.tokens.set(key, { token, expiresAt: Date.now() + TOKEN_TTL_MS });
    return token;
  }
}
