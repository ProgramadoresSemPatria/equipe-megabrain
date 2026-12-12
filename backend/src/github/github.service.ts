import { Injectable } from '@nestjs/common';
import { Octokit } from '@octokit/rest';
import type { WorkflowRun } from '../challenge/domain/submission';
import { toGithubError, GithubApiError } from './github-error';
import { parseResults, readZipEntry, MAX_RESULTS_BYTES, RESULTS_FILE, type ResultsFile } from './domain/results';

const TIMEOUT_MS = 10_000;
const COMPARE_PAGE = 100;
const COMPARE_MAX_PAGES = 30;
// Runner hospedado pelo GitHub: o `runner_group_name` dos jobs (design.md pede confirmar o campo na implementação).
const HOSTED_RUNNER_GROUP = 'GitHub Actions';
export const RESULTS_ARTIFACT = 'skillproof-results';

export type GithubRun = WorkflowRun & { id: number };
export interface TreeEntry {
  path: string;
  size: number;
}

/**
 * Cliente do GitHub (CHAL-02, CHAL-04, CHAL-12). Cada método recebe o token do candidato, já decifrado:
 * o serviço não guarda estado. Toda falha sai como `GithubApiError`. A única escrita no repositório do
 * candidato é `commitFiles`, usada uma vez, no commit de configuração (CHAL-20).
 */
@Injectable()
export class GithubService {
  /** CHAL-02: repositório público na conta do dono do token, a partir do template da trilha. */
  createRepoFromTemplate(token: string, template: { owner: string; repo: string }, name: string) {
    return this.call(async (api) => {
      const { data } = await api.repos.createUsingTemplate({ template_owner: template.owner, template_repo: template.repo, name, private: false });
      return { owner: data.owner.login, name: data.name, url: data.html_url };
    }, token);
  }

  /** Branch padrão e o SHA da ponta dela (CHAL-03 e CHAL-21). */
  getDefaultBranchHead(token: string, owner: string, repo: string) {
    return this.call(async (api) => {
      const { data: info } = await api.repos.get({ owner, repo });
      const { data: branch } = await api.repos.getBranch({ owner, repo, branch: info.default_branch });
      return { branch: info.default_branch, sha: branch.commit.sha };
    }, token);
  }

  /** CHAL-03: um commit só com os arquivos, na ponta da branch (sem force). Devolve o SHA do commit. */
  commitFiles(token: string, owner: string, repo: string, branch: string, files: { path: string; content: string }[], message: string) {
    return this.call(async (api) => {
      const ref = `heads/${branch}`;
      const { data: head } = await api.git.getRef({ owner, repo, ref });
      const { data: parent } = await api.git.getCommit({ owner, repo, commit_sha: head.object.sha });
      const { data: tree } = await api.git.createTree({
        owner,
        repo,
        base_tree: parent.tree.sha,
        tree: files.map((f) => ({ path: f.path, mode: '100644' as const, type: 'blob' as const, content: f.content })),
      });
      const { data: commit } = await api.git.createCommit({ owner, repo, message, tree: tree.sha, parents: [parent.sha] });
      await api.git.updateRef({ owner, repo, ref, sha: commit.sha });
      return commit.sha;
    }, token);
  }

  /** CHAL-04: webhook de `push` e `workflow_run` com o segredo HMAC do repositório. */
  createWebhook(token: string, owner: string, repo: string, config: { url: string; secret: string }) {
    return this.call(async (api) => {
      const { data } = await api.repos.createWebhook({
        owner,
        repo,
        events: ['push', 'workflow_run'],
        config: { url: config.url, secret: config.secret, content_type: 'json', insecure_ssl: '0' },
      });
      return data.id;
    }, token);
  }

  /** CHAL-10: arquivos alterados entre os dois SHAs, com o nome antigo de cada renomeado (sair de um arquivo protegido também conta). */
  compareChangedFiles(token: string, owner: string, repo: string, base: string, head: string) {
    return this.call(async (api) => {
      const changed = new Set<string>();
      for (let page = 1; page <= COMPARE_MAX_PAGES; page++) {
        const { data } = await api.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${base}...${head}`, per_page: COMPARE_PAGE, page });
        for (const file of data.files ?? []) {
          changed.add(file.filename);
          if (file.previous_filename) changed.add(file.previous_filename);
        }
        if ((data.files?.length ?? 0) < COMPARE_PAGE) return [...changed];
      }
      // Sem ver todos os arquivos não dá para afirmar que nenhum é proibido.
      throw new GithubApiError('compare grande demais para conferir', 'REJECTED', null, false);
    }, token);
  }

  /**
   * INT-02: linhas alteradas (adições + remoções) em cada commit entre os dois SHAs.
   * shortcut: lê só os 100 primeiros commits do compare; acima disso o sinal é calculado só sobre eles (não recusa nem some), subir paginando se um desafio passar de 100 commits.
   */
  commitLineCounts(token: string, owner: string, repo: string, base: string, head: string) {
    return this.call(async (api) => {
      const { data } = await api.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${base}...${head}`, per_page: 100 });
      return Promise.all(data.commits.map(async ({ sha }) => (await api.repos.getCommit({ owner, repo, ref: sha })).data.stats?.total ?? 0));
    }, token);
  }

  /** CHAL-12: o run mais recente de `grade.yml` em `push` para o SHA, ou null (CHAL-24). */
  findGradeRun(token: string, owner: string, repo: string, sha: string): Promise<GithubRun | null> {
    return this.call(async (api) => {
      const { data } = await api.actions.listWorkflowRuns({ owner, repo, workflow_id: 'grade.yml', head_sha: sha, event: 'push', per_page: 20 });
      const run = [...data.workflow_runs].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      if (!run) return null;

      const status = run.status === 'completed' || run.status === 'in_progress' ? run.status : 'queued';
      // Só um run concluído tem jobs com runner definido; enquanto roda, a decisão fica pendente e a checagem repete na conclusão.
      let hostedRunner = true;
      if (status === 'completed') {
        const { data: jobs } = await api.actions.listJobsForWorkflowRun({ owner, repo, run_id: run.id, per_page: 100 });
        hostedRunner = jobs.jobs.length > 0 && jobs.jobs.every((job) => job.runner_group_name === HOSTED_RUNNER_GROUP);
      }
      return {
        id: run.id,
        path: run.path,
        event: run.event,
        headSha: run.head_sha,
        status,
        conclusion: run.conclusion,
        createdAt: new Date(run.created_at),
        hostedRunner,
      } satisfies GithubRun;
    }, token);
  }

  /** CHAL-12: o `skillproof-results.json` do artefato do run, ou null se não existe, expirou ou está malformado. */
  readResults(token: string, owner: string, repo: string, runId: number): Promise<ResultsFile | null> {
    return this.call(async (api) => {
      const { data } = await api.actions.listWorkflowRunArtifacts({ owner, repo, run_id: runId, name: RESULTS_ARTIFACT });
      const artifact = data.artifacts.find((a) => !a.expired && a.size_in_bytes <= MAX_RESULTS_BYTES);
      if (!artifact) return null;
      const zip = await api.actions.downloadArtifact({ owner, repo, artifact_id: artifact.id, archive_format: 'zip' });
      const entry = readZipEntry(Buffer.from(zip.data as ArrayBuffer), RESULTS_FILE);
      return entry ? parseResults(entry.toString('utf8')) : null;
    }, token);
  }

  /** Árvore de arquivos (blobs) do SHA, para a revisão de código (REV-01). */
  listTree(token: string, owner: string, repo: string, sha: string): Promise<TreeEntry[]> {
    return this.call(async (api) => {
      const { data } = await api.git.getTree({ owner, repo, tree_sha: sha, recursive: 'true' });
      // Árvore cortada pelo GitHub: revisar só parte do código mudaria a nota sem ninguém saber.
      if (data.truncated) throw new GithubApiError('árvore do repositório grande demais', 'REJECTED', null, false);
      return data.tree.flatMap((e) => (e.type === 'blob' && e.path ? [{ path: e.path, size: e.size ?? 0 }] : []));
    }, token);
  }

  /** Conteúdo UTF-8 de um arquivo no SHA. */
  readFile(token: string, owner: string, repo: string, sha: string, path: string): Promise<string> {
    return this.call(async (api) => {
      const { data } = await api.repos.getContent({ owner, repo, path, ref: sha, mediaType: { format: 'raw' } });
      // Pasta, symlink e submódulo voltam como objeto ou lista: não são código para revisar.
      if (typeof data !== 'string') throw new GithubApiError(`${path} não é um arquivo`, 'REJECTED', null, false);
      return data;
    }, token);
  }

  private async call<T>(run: (api: Octokit['rest']) => Promise<T>, token: string): Promise<T> {
    const octokit = new Octokit({
      auth: token,
      userAgent: 'SkillProof',
      request: { fetch: (url: string | URL | Request, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }) },
    });
    try {
      return await run(octokit.rest);
    } catch (error) {
      throw toGithubError(error);
    }
  }
}
