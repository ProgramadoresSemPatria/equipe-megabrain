import { crc32 as zlibCrc32 } from 'node:zlib';
import nock from 'nock';
import { encryptToken } from '../../src/github/token-crypto';

export const GH_TOKEN = 'gho_ana';
export const BASE_SHA_TEMPLATE = 'b'.repeat(40);
export const CONFIG_COMMIT = 'c'.repeat(40);
export const TEMPLATE_CONFIG = JSON.stringify({ seed: 'local', variant: 'local', steps: [{ number: 1, allowedFiles: ['src/a.py'] }] });
export const TEMPLATE_STEPS = 'Variante `{{variant}}` · seed `{{seed}}` · topK {{topK}}';

const api = () => nock('https://api.github.com', { reqheaders: { authorization: `token ${GH_TOKEN}` } });
const REPO = /^\/repos\/ana\/(skillproof-ai-engineer-[0-9a-f]{4})/;

export function tokenKey() {
  return Buffer.from(process.env.GITHUB_TOKEN_KEY!, 'base64');
}

export function encryptedGhToken() {
  return encryptToken(GH_TOKEN, tokenKey());
}

export interface ProvisionCapture {
  repoName?: string;
  generateBody?: Record<string, unknown>;
  treeBody?: { base_tree: string; tree: { path: string; content: string }[] };
  commitBody?: { message: string; parents: string[] };
  hookBody?: { events: string[]; config: { url: string; secret: string } };
  calls: string[];
}

/** O GitHub que a T37 enxerga: cria o repo, lê o template, grava a configuração e cria o webhook. */
/** `branchMisses`: quantas leituras da branch respondem 404 antes de ela existir (o GitHub demora a materializar a `main` do repo novo). */
export function mockProvision({ webhook = 'ok' as 'ok' | 'invalid', repo = true, branchMisses = 0 } = {}): ProvisionCapture {
  const seen: ProvisionCapture = { calls: [] };
  if (repo) {
    api()
      .post('/repos/matheuscostabeber/skillproof-template-ai-engineer/generate', (body) => {
        seen.calls.push('generate');
        seen.generateBody = body;
        seen.repoName = body.name;
        return true;
      })
      // Um reply com (uri, body) trava com o fetch do Node no nock 15: o corpo vem do matcher acima.
      .reply(201, () => ({ name: seen.repoName, html_url: `https://github.com/ana/${seen.repoName}`, owner: { login: 'ana' } }));
  }
  api().get(new RegExp(`${REPO.source}$`)).times(branchMisses + 1).reply(200, { default_branch: 'main' });
  if (branchMisses > 0) {
    api().get(new RegExp(`${REPO.source}/branches/main$`)).times(branchMisses).reply(404, { message: 'Branch not found' });
  }
  api()
    .get(new RegExp(`${REPO.source}/branches/main$`))
    .reply(200, () => ({ commit: { sha: BASE_SHA_TEMPLATE } }));
  api().get(new RegExp(`${REPO.source}/contents/skillproof\\.config\\.json`)).query(true).reply(200, TEMPLATE_CONFIG);
  api().get(new RegExp(`${REPO.source}/contents/STEPS\\.md`)).query(true).reply(200, TEMPLATE_STEPS);
  api().get(new RegExp(`${REPO.source}/git/ref/heads%2Fmain`)).reply(200, { object: { sha: BASE_SHA_TEMPLATE } });
  api().get(new RegExp(`${REPO.source}/git/commits/${BASE_SHA_TEMPLATE}`)).reply(200, { sha: BASE_SHA_TEMPLATE, tree: { sha: 't0' } });
  api()
    .post(new RegExp(`${REPO.source}/git/trees`), (body) => {
      seen.treeBody = body;
      return true;
    })
    .reply(201, { sha: 't1' });
  api()
    .post(new RegExp(`${REPO.source}/git/commits`), (body) => {
      seen.calls.push('config-commit');
      seen.commitBody = body;
      return true;
    })
    .reply(201, { sha: CONFIG_COMMIT });
  api().patch(new RegExp(`${REPO.source}/git/refs/heads%2Fmain`)).reply(200, {});
  const hook = api().post(new RegExp(`${REPO.source}/hooks`), (body) => {
    seen.calls.push('webhook');
    seen.hookBody = body;
    return true;
  });
  if (webhook === 'ok') {
    hook.reply(201, { id: 4242 });
  } else {
    hook.reply(422, { message: 'Validation Failed: url is not reachable' });
  }
  return seen;
}

/** Zip de um arquivo só, sem compressão: o formato do artefato que o GitHub devolve. */
export function zipOf(name: string, content: string): Buffer {
  const data = Buffer.from(content);
  const nameBytes = Buffer.from(name);
  const crc = zlibCrc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  const centralOffset = local.length + nameBytes.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + nameBytes.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([local, nameBytes, data, central, nameBytes, end]);
}


export interface EvalMock {
  files?: string[];
  /** Run de grade.yml do SHA; `null` = o GitHub não tem run. */
  run?: { id?: number; status: string; conclusion: string | null; createdAt: string; path?: string; event?: string } | null;
  runnerGroup?: string;
  /** Conteúdo do skillproof-results.json; omitido = run sem artefato. */
  results?: { sha: string; steps: { step: number; tests: { name: string; passed: boolean }[] }[] };
}

/** O GitHub que a avaliação de uma etapa enxerga (só leituras): compare, run, jobs, artefato e zip. */
export function mockEvaluation(base: string, sha: string, mock: EvalMock = {}) {
  const { files = ['src/retriever.py'], run = null, runnerGroup = 'GitHub Actions', results } = mock;
  const root = '/repos/ana/skillproof-ai-engineer-7f3a';
  api().get(`${root}/compare/${base}...${sha}`).query(true).reply(200, { files: files.map((filename) => ({ filename })) });
  api()
    .get(`${root}/actions/workflows/grade.yml/runs`)
    .query(true)
    .reply(200, {
      total_count: run ? 1 : 0,
      workflow_runs: run ? [{ id: run.id ?? 900, path: run.path ?? '.github/workflows/grade.yml', event: run.event ?? 'push', head_sha: sha, status: run.status, conclusion: run.conclusion, created_at: run.createdAt }] : [],
    });
  if (run?.status === 'completed') {
    api().get(`${root}/actions/runs/${run.id ?? 900}/jobs`).query(true).reply(200, { total_count: 1, jobs: [{ runner_group_name: runnerGroup }] });
    if (run.conclusion === 'success' || run.conclusion === 'failure') {
      api()
        .get(`${root}/actions/runs/${run.id ?? 900}/artifacts`)
        .query(true)
        .reply(200, { total_count: results ? 1 : 0, artifacts: results ? [{ id: 55, name: 'skillproof-results', expired: false, size_in_bytes: 500 }] : [] });
      if (results) {
        api().get(`${root}/actions/artifacts/55/zip`).reply(302, undefined, { location: 'https://pipelines.test/zip/55' });
        nock('https://pipelines.test').get('/zip/55').reply(200, zipOf('skillproof-results.json', JSON.stringify(results)), { 'content-type': 'application/zip' });
      }
    }
  }
}
