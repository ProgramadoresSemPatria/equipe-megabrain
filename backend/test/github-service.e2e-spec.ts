import { PrismaClient } from '@prisma/client';
import nock from 'nock';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/config/config';
import { GithubCodeSource } from '../src/github/github-code-source';
import { GithubApiError } from '../src/github/github-error';
import { GithubService } from '../src/github/github.service';
import { encryptToken } from '../src/github/token-crypto';
import { resetDb } from './support/helpers';
import { DEFLATED_ZIP } from './support/results-zip';

const API = 'https://api.github.com';
const TOKEN = 'gho_candidate';
const SHA = 'a'.repeat(40);
const github = new GithubService();

const authed = () => nock(API, { reqheaders: { authorization: `token ${TOKEN}` } });

async function failure(promise: Promise<unknown>): Promise<GithubApiError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GithubApiError);
  return error as GithubApiError;
}

describe('T36 cliente do GitHub (CHAL-02, CHAL-04, CHAL-12)', () => {
  beforeAll(() => {
    nock.disableNetConnect();
  });
  afterEach(() => {
    expect(nock.pendingMocks()).toEqual([]);
    nock.cleanAll();
  });
  afterAll(() => {
    nock.enableNetConnect();
  });

  it('CHAL-02 cria o repositório público a partir do template e devolve dono, nome e url', async () => {
    authed()
      .post('/repos/skillproof/tpl-ai/generate', (body) => body.name === 'skillproof-ana' && body.private === false)
      .reply(201, { name: 'skillproof-ana', html_url: 'https://github.com/ana/skillproof-ana', owner: { login: 'ana' } });

    const repo = await github.createRepoFromTemplate(TOKEN, { owner: 'skillproof', repo: 'tpl-ai' }, 'skillproof-ana');

    expect(repo).toEqual({ owner: 'ana', name: 'skillproof-ana', url: 'https://github.com/ana/skillproof-ana' });
  });

  it('CHAL-02 nome de repositório já usado (422) vira erro UNPROCESSABLE sem retry', async () => {
    authed().post('/repos/skillproof/tpl-ai/generate').reply(422, { message: 'name already exists on this account' });

    const error = await failure(github.createRepoFromTemplate(TOKEN, { owner: 'skillproof', repo: 'tpl-ai' }, 'x'));

    expect(error).toMatchObject({ kind: 'UNPROCESSABLE', status: 422, retryable: false });
    expect(error.message).toContain('name already exists');
  });

  it('CHAL-03 lê a branch padrão e o SHA da ponta', async () => {
    authed().get('/repos/ana/r').reply(200, { default_branch: 'main' });
    authed().get('/repos/ana/r/branches/main').reply(200, { commit: { sha: SHA } });

    expect(await github.getDefaultBranchHead(TOKEN, 'ana', 'r')).toEqual({ branch: 'main', sha: SHA });
  });

  it('CHAL-03 grava os arquivos de configuração num único commit sobre a ponta da branch, sem force', async () => {
    authed().get('/repos/ana/r/git/ref/heads%2Fmain').reply(200, { object: { sha: SHA } });
    authed().get(`/repos/ana/r/git/commits/${SHA}`).reply(200, { sha: SHA, tree: { sha: 't0' } });
    authed()
      .post('/repos/ana/r/git/trees', (body) => body.base_tree === 't0' && body.tree.length === 2 && body.tree[0].path === 'skillproof.config.json' && body.tree[1].content === '# passos')
      .reply(201, { sha: 't1' });
    authed()
      .post('/repos/ana/r/git/commits', (body) => body.tree === 't1' && body.parents[0] === SHA && body.message === 'chore: configurar desafio')
      .reply(201, { sha: 'c1' });
    authed().patch('/repos/ana/r/git/refs/heads%2Fmain', (body) => body.sha === 'c1' && !body.force).reply(200, {});

    const sha = await github.commitFiles(TOKEN, 'ana', 'r', 'main', [
      { path: 'skillproof.config.json', content: '{}' },
      { path: 'STEPS.md', content: '# passos' },
    ], 'chore: configurar desafio');

    expect(sha).toBe('c1');
  });

  it('CHAL-04 cria o webhook de push e workflow_run com o segredo e devolve o id', async () => {
    authed()
      .post('/repos/ana/r/hooks', (body) => body.config.secret === 's3cret' && body.config.url === 'https://api.test/webhooks/github' && body.events.join() === 'push,workflow_run')
      .reply(201, { id: 99 });

    expect(await github.createWebhook(TOKEN, 'ana', 'r', { url: 'https://api.test/webhooks/github', secret: 's3cret' })).toBe(99);
  });

  it('CHAL-10 compare junta as páginas e inclui o nome antigo de um arquivo renomeado', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ filename: `src/f${i}.py` }));
    authed().get(`/repos/ana/r/compare/base...${SHA}`).query({ per_page: 100, page: 1 }).reply(200, { files: page1 });
    authed()
      .get(`/repos/ana/r/compare/base...${SHA}`)
      .query({ per_page: 100, page: 2 })
      .reply(200, { files: [{ filename: 'src/novo.py', previous_filename: 'grader/tests/step1.py' }] });

    const files = await github.compareChangedFiles(TOKEN, 'ana', 'r', 'base', SHA);

    expect(files).toHaveLength(102);
    expect(files).toContain('grader/tests/step1.py');
    expect(files).toContain('src/novo.py');
  });

  it('CHAL-12 acha o run de grade.yml do SHA em push, com runner hospedado, e escolhe o mais recente', async () => {
    const run = (id: number, createdAt: string) => ({
      id, path: '.github/workflows/grade.yml', event: 'push', head_sha: SHA, status: 'completed', conclusion: 'success', created_at: createdAt,
    });
    authed()
      .get('/repos/ana/r/actions/workflows/grade.yml/runs')
      .query({ head_sha: SHA, event: 'push', per_page: 20 })
      .reply(200, { total_count: 2, workflow_runs: [run(1, '2026-12-12T14:00:00Z'), run(2, '2026-12-12T14:05:00Z')] });
    authed().get('/repos/ana/r/actions/runs/2/jobs').query({ per_page: 100 }).reply(200, { total_count: 1, jobs: [{ runner_group_name: 'GitHub Actions' }] });

    expect(await github.findGradeRun(TOKEN, 'ana', 'r', SHA)).toEqual({
      id: 2,
      path: '.github/workflows/grade.yml',
      event: 'push',
      headSha: SHA,
      status: 'completed',
      conclusion: 'success',
      createdAt: new Date('2026-12-12T14:05:00Z'),
      hostedRunner: true,
    });
  });

  it('CHAL-12 run concluído em runner próprio sai com hostedRunner falso', async () => {
    authed()
      .get('/repos/ana/r/actions/workflows/grade.yml/runs')
      .query(true)
      .reply(200, { total_count: 1, workflow_runs: [{ id: 3, path: '.github/workflows/grade.yml', event: 'push', head_sha: SHA, status: 'completed', conclusion: 'success', created_at: '2026-12-12T14:00:00Z' }] });
    authed().get('/repos/ana/r/actions/runs/3/jobs').query(true).reply(200, { total_count: 1, jobs: [{ runner_group_name: 'Default' }] });

    expect((await github.findGradeRun(TOKEN, 'ana', 'r', SHA))?.hostedRunner).toBe(false);
  });

  it('CHAL-11 run em andamento não consulta os jobs e sem run devolve null (CHAL-24)', async () => {
    authed()
      .get('/repos/ana/r/actions/workflows/grade.yml/runs')
      .query(true)
      .reply(200, { total_count: 1, workflow_runs: [{ id: 4, path: '.github/workflows/grade.yml', event: 'push', head_sha: SHA, status: 'in_progress', conclusion: null, created_at: '2026-12-12T14:00:00Z' }] });
    expect(await github.findGradeRun(TOKEN, 'ana', 'r', SHA)).toMatchObject({ id: 4, status: 'in_progress', conclusion: null });

    authed().get('/repos/ana/r/actions/workflows/grade.yml/runs').query(true).reply(200, { total_count: 0, workflow_runs: [] });
    expect(await github.findGradeRun(TOKEN, 'ana', 'r', SHA)).toBeNull();
  });

  it('CHAL-12 baixa o artefato skillproof-results (zip em redirect) e devolve os resultados', async () => {
    authed()
      .get('/repos/ana/r/actions/runs/2/artifacts')
      .query({ name: 'skillproof-results' })
      .reply(200, { total_count: 1, artifacts: [{ id: 7, name: 'skillproof-results', expired: false, size_in_bytes: 400 }] });
    authed().get('/repos/ana/r/actions/artifacts/7/zip').reply(302, undefined, { location: 'https://pipelines.test/zip/7' });
    nock('https://pipelines.test').get('/zip/7').reply(200, DEFLATED_ZIP, { 'content-type': 'application/zip' });

    expect(await github.readResults(TOKEN, 'ana', 'r', 2)).toEqual({ sha: 'abc', steps: [{ step: 1, tests: [{ name: 't1', passed: true }] }] });
  });

  it('CHAL-12 sem artefato, ou com o artefato expirado, não há resultado', async () => {
    authed().get('/repos/ana/r/actions/runs/2/artifacts').query(true).reply(200, { total_count: 0, artifacts: [] });
    expect(await github.readResults(TOKEN, 'ana', 'r', 2)).toBeNull();

    authed()
      .get('/repos/ana/r/actions/runs/2/artifacts')
      .query(true)
      .reply(200, { total_count: 1, artifacts: [{ id: 7, name: 'skillproof-results', expired: true, size_in_bytes: 400 }] });
    expect(await github.readResults(TOKEN, 'ana', 'r', 2)).toBeNull();
  });

  it('REV-01 lista só os blobs da árvore do SHA e lê um arquivo como texto', async () => {
    authed()
      .get(`/repos/ana/r/git/trees/${SHA}`)
      .query({ recursive: 'true' })
      .reply(200, { truncated: false, tree: [{ type: 'tree', path: 'src' }, { type: 'blob', path: 'src/a.py', size: 12 }] });
    authed().get('/repos/ana/r/contents/src%2Fa.py').query({ ref: SHA }).matchHeader('accept', /raw/).reply(200, 'print(1)\n');

    expect(await github.listTree(TOKEN, 'ana', 'r', SHA)).toEqual([{ path: 'src/a.py', size: 12 }]);
    expect(await github.readFile(TOKEN, 'ana', 'r', SHA, 'src/a.py')).toBe('print(1)\n');
  });

  it('REV-01 árvore cortada pelo GitHub é erro, não uma revisão parcial', async () => {
    authed().get(`/repos/ana/r/git/trees/${SHA}`).query(true).reply(200, { truncated: true, tree: [] });

    expect(await failure(github.listTree(TOKEN, 'ana', 'r', SHA))).toMatchObject({ retryable: false });
  });

  it('rate limit (403 com cota zerada) e 429 são erros com retry', async () => {
    authed().get('/repos/ana/r').reply(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' });
    expect(await failure(github.getDefaultBranchHead(TOKEN, 'ana', 'r'))).toMatchObject({ kind: 'RATE_LIMITED', status: 403, retryable: true });

    authed().get('/repos/ana/r').reply(429, { message: 'secondary rate limit' }, { 'retry-after': '60' });
    expect(await failure(github.getDefaultBranchHead(TOKEN, 'ana', 'r'))).toMatchObject({ kind: 'RATE_LIMITED', status: 429, retryable: true });
  });

  it('403 sem rate limit (permissão) não tem retry; 5xx e rede caída têm', async () => {
    authed().get('/repos/ana/r').reply(403, { message: 'Resource not accessible' }, { 'x-ratelimit-remaining': '4999' });
    expect(await failure(github.getDefaultBranchHead(TOKEN, 'ana', 'r'))).toMatchObject({ kind: 'REJECTED', retryable: false });

    authed().get('/repos/ana/r').reply(502, { message: 'Bad Gateway' });
    expect(await failure(github.getDefaultBranchHead(TOKEN, 'ana', 'r'))).toMatchObject({ kind: 'UNAVAILABLE', status: 502, retryable: true });

    authed().get('/repos/ana/r').replyWithError('socket hang up');
    expect(await failure(github.getDefaultBranchHead(TOKEN, 'ana', 'r'))).toMatchObject({ kind: 'UNAVAILABLE', retryable: true });
  });

  it('REV-01 pasta ou symlink no lugar do arquivo é erro, não conteúdo', async () => {
    authed().get('/repos/ana/r/contents/src').query({ ref: SHA }).reply(200, [{ type: 'file', name: 'a.py' }]);

    expect(await failure(github.readFile(TOKEN, 'ana', 'r', SHA, 'src'))).toMatchObject({ retryable: false });
  });
});

describe('T36 GithubCodeSource (REV-01)', () => {
  const prisma = new PrismaClient();
  const tokenKey = Buffer.alloc(32, 9);
  const source = new GithubCodeSource({ github: { tokenKey } } as AppConfig, prisma as never, github);
  const ref = { owner: 'ana', name: 'r', sha: SHA };

  beforeAll(async () => {
    nock.disableNetConnect();
    await resetDb(prisma);
    await prisma.githubAccount.deleteMany();
    const user = await prisma.user.create({ data: { name: 'Ana', email: 'ana-source@example.com', passwordHash: 'x' } });
    await prisma.githubAccount.create({ data: { userId: user.id, githubId: 1n, login: 'ana', tokenEncrypted: encryptToken(TOKEN, tokenKey) } });
    const attempt = await prisma.attempt.create({ data: { userId: user.id, track: 'AI_ENGINEER', status: 'ANALYZING' } });
    await prisma.challengeRun.create({
      data: { attemptId: attempt.id, tryNumber: 1, seed: 's', variant: 'a', repoOwner: 'ana', repoName: 'r', provisionStatus: 'READY' },
    });
  });
  afterAll(async () => {
    await resetDb(prisma);
    await prisma.githubAccount.deleteMany();
    await prisma.$disconnect();
    nock.enableNetConnect();
  });
  afterEach(() => nock.cleanAll());

  it('REV-01 lê a árvore e os arquivos com o token do dono do repositório, resolvido uma vez só', async () => {
    authed().get(`/repos/ana/r/git/trees/${SHA}`).query(true).reply(200, { truncated: false, tree: [{ type: 'blob', path: 'a.py', size: 3 }, { type: 'blob', path: 'b.py', size: 3 }] });
    authed().get('/repos/ana/r/contents/a.py').query(true).reply(200, 'a=1');
    authed().get('/repos/ana/r/contents/b.py').query(true).reply(200, 'b=2');

    expect(await source.listFiles(ref)).toHaveLength(2);
    // Sem a conta do GitHub, só o token em cache explica as duas leituras seguintes.
    await prisma.githubAccount.deleteMany();
    expect(await Promise.all([source.readFile(ref, 'a.py'), source.readFile(ref, 'b.py')])).toEqual(['a=1', 'b=2']);
  });

  it('REV-01 repositório que não é de nenhuma tentativa não tem token: erro sem retry', async () => {
    expect(await failure(source.listFiles({ owner: 'outro', name: 'repo', sha: SHA }))).toMatchObject({ kind: 'UNAUTHORIZED', retryable: false });
  });
});
