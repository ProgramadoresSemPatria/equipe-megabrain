import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHALLENGE_POLL_MS } from '@/features/challenge/poll';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import ChallengePage from './page';
import { toast } from 'sonner';

const replace = vi.fn();
// O `useRouter` do Next devolve sempre o mesmo objeto; o mock também, ou a carga reinicia a cada render.
const router = { push: vi.fn(), replace };
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/attempt/challenge',
  useRouter: () => router,
}));

type ChallengeState = Schemas['ChallengeState'];
type ChallengeStep = Schemas['ChallengeStep'];
type StepSubmission = Schemas['StepSubmission'];

// Espelham os exemplos de `GET /v1/attempts/current/challenge` em backend/contracts/api.openapi.yaml.
const REPO = {
  owner: 'anaribeiro',
  name: 'skillproof-ai-engineer-7f3k',
  fullName: 'anaribeiro/skillproof-ai-engineer-7f3k',
  url: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
};
const STEP_1_DONE: ChallengeStep = {
  number: 1,
  title: 'Busca nos documentos',
  instructions: 'Implemente `retrieve()` para devolver os trechos mais relevantes.',
  allowedFiles: ['src/retriever.py', 'src/index.py', 'tests/test_mine_*.py'],
  state: 'DONE',
  acceptedSha: '51c0e9a4b1f2d3c4e5f6a7b8c9d0e1f2a3b4c5d6',
  testsPassed: 6,
  testsTotal: 6,
  lastSubmission: null,
};
const STEP_2: ChallengeStep = {
  number: 2,
  title: 'Resposta com citações',
  instructions: 'Gere a resposta a partir dos trechos recuperados, citando o id de cada trecho.',
  allowedFiles: ['src/answer.py', 'src/schema.py', 'tests/test_mine_*.py'],
  state: 'IN_PROGRESS',
  acceptedSha: null,
  testsPassed: null,
  testsTotal: null,
  lastSubmission: null,
};
const STEP_3_LOCKED: ChallengeStep = {
  number: 3,
  title: 'Recusa e nova tentativa',
  instructions: 'Recuse quando não houver trecho acima do limiar.',
  allowedFiles: ['src/answer.py', 'src/guard.py', 'tests/test_mine_*.py'],
  state: 'LOCKED',
  acceptedSha: null,
  testsPassed: null,
  testsTotal: null,
  lastSubmission: null,
};
const SHA_PUSH = 'e81b04d7c6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1';
const LAST_PUSH_4_DE_7: NonNullable<ChallengeState['lastPush']> = {
  sha: SHA_PUSH,
  receivedAt: '2026-12-12T14:41:07Z',
  afterDeadline: false,
  pipeline: {
    status: 'COMPLETED',
    steps: [
      {
        step: 2,
        passed: 4,
        total: 7,
        tests: [
          { name: 'test_cites_existing_chunk', passed: true },
          { name: 'test_schema_valid', passed: true },
          { name: 'test_answer_language', passed: true },
          { name: 'test_no_uncited_claims', passed: true },
          { name: 'test_multi_chunk_citation', passed: false },
          { name: 'test_seed_fields', passed: false },
          { name: 'test_max_tokens', passed: false },
        ],
      },
    ],
  },
};
const IN_PROGRESS_BASE: ChallengeState = {
  status: 'IN_PROGRESS',
  tryNumber: 1,
  maxTries: 2,
  githubLogin: 'anaribeiro',
  repo: REPO,
  variant: '7f3k',
  deadlineAt: '2026-12-12T15:36:00Z',
  provisionError: null,
  currentStep: 2,
  steps: [STEP_1_DONE, STEP_2, STEP_3_LOCKED],
  lastPush: LAST_PUSH_4_DE_7,
  closed: null,
  pausedFrom: null,
  paused: null,
  serverTime: '2026-12-12T14:57:48Z',
};
const NO_STEPS: Pick<ChallengeState, 'currentStep' | 'steps' | 'lastPush' | 'closed' | 'deadlineAt'> = {
  currentStep: null,
  steps: [],
  lastPush: null,
  closed: null,
  deadlineAt: null,
};

const DESAFIO_TERMO: ChallengeState = {
  ...IN_PROGRESS_BASE,
  ...NO_STEPS,
  status: 'NOT_STARTED',
  tryNumber: 0,
  repo: null,
  variant: null,
  serverTime: '2026-12-12T14:32:00Z',
};
const DESAFIO_CRIANDO_REPO: ChallengeState = {
  ...DESAFIO_TERMO,
  status: 'PROVISIONING',
  tryNumber: 1,
  variant: '7f3k',
  serverTime: '2026-12-12T14:35:40Z',
};
const DESAFIO_ERRO_REPO: ChallengeState = {
  ...DESAFIO_CRIANDO_REPO,
  status: 'PROVISION_FAILED',
  provisionError: {
    code: 'GITHUB_REPO_CREATE_FAILED',
    message: 'Repository creation failed: name already exists on this account',
  },
  serverTime: '2026-12-12T14:35:55Z',
};
const CODE_CHALLENGE: ChallengeState = IN_PROGRESS_BASE;

function submission(overrides: Partial<StepSubmission>): StepSubmission {
  return {
    id: '3e9f1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b',
    step: 2,
    sha: SHA_PUSH,
    status: 'PENDING_PIPELINE',
    createdAt: '2026-12-12T14:57:30Z',
    decidedAt: null,
    forbiddenFiles: [],
    revertCommand: null,
    tests: [],
    passedCount: null,
    totalCount: null,
    ...overrides,
  };
}
function withSubmission(lastSubmission: StepSubmission, extra: Partial<ChallengeState> = {}): ChallengeState {
  return {
    ...IN_PROGRESS_BASE,
    steps: [STEP_1_DONE, { ...STEP_2, lastSubmission }, STEP_3_LOCKED],
    ...extra,
  };
}
const ENVIO_RECUSADO = withSubmission(
  submission({
    sha: 'c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3',
    status: 'REJECTED_FILES',
    decidedAt: '2026-12-12T14:57:33Z',
    forbiddenFiles: ['.github/workflows/grade.yml', 'tests/test_step2_citations.py'],
    revertCommand: 'git checkout 51c0e9a -- .github tests/test_step2_citations.py',
  }),
  {
    lastPush: {
      sha: 'c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3',
      receivedAt: '2026-12-12T14:57:10Z',
      afterDeadline: false,
      pipeline: { status: 'RUNNING', steps: [] },
    },
  },
);
const AGUARDANDO_PIPELINE = withSubmission(submission({}));
const ETAPA_RECUSADA_TESTES = withSubmission(
  submission({
    status: 'REJECTED_TESTS',
    decidedAt: '2026-12-12T14:43:10Z',
    tests: LAST_PUSH_4_DE_7.pipeline!.steps[0]!.tests,
    passedCount: 4,
    totalCount: 7,
  }),
);
const PIPELINE_NAO_ENCONTRADO = withSubmission(
  submission({ sha: '7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b', status: 'PIPELINE_NOT_FOUND', decidedAt: '2026-12-12T15:00:00Z' }),
  {
    lastPush: {
      sha: '7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b',
      receivedAt: '2026-12-12T14:49:40Z',
      afterDeadline: false,
      pipeline: { status: 'NOT_FOUND', steps: [] },
    },
  },
);
const DESAFIO_ENCERRADO: ChallengeState = {
  ...IN_PROGRESS_BASE,
  status: 'CLOSED',
  currentStep: null,
  steps: [STEP_1_DONE, STEP_2, STEP_3_LOCKED],
  lastPush: null,
  closed: {
    reason: 'FINISHED',
    closedAt: '2026-12-12T15:05:00Z',
    finalSha: SHA_PUSH,
    lastPushInTimeAt: '2026-12-12T14:41:07Z',
    stepsDone: 1,
    testsScore: 20,
    ignoredPushes: [],
  },
  serverTime: '2026-12-12T15:06:00Z',
};
// Exemplo `desafio-refazer`: 1ª reprovação, com o resumo do desafio encerrado.
const DESAFIO_REFAZER: ChallengeState = {
  ...DESAFIO_ENCERRADO,
  status: 'RETRY_AVAILABLE',
  serverTime: '2026-12-12T15:10:00Z',
};

// Exemplo `desafio-pausado`: pausa durante o desafio; prazo `null` e tempo congelado em `paused`.
const DESAFIO_PAUSADO: ChallengeState = {
  ...IN_PROGRESS_BASE,
  deadlineAt: null,
  lastPush: null,
  pausedFrom: 'CHALLENGE',
  paused: { since: '2026-12-12T14:50:00Z', frozenRemainingSeconds: 2760 },
  serverTime: '2026-12-12T14:58:00Z',
};
// Exemplo `desafio-encerrado-pausado`: a análise estourou o teto de custo; `status` segue `CLOSED`.
const DESAFIO_ENCERRADO_PAUSADO: ChallengeState = {
  ...DESAFIO_ENCERRADO,
  deadlineAt: null,
  pausedFrom: 'ANALYZING',
  paused: { since: '2026-12-12T15:06:00Z', frozenRemainingSeconds: null },
};
function withPipeline(pipeline: NonNullable<ChallengeState['lastPush']>['pipeline']): ChallengeState {
  return { ...IN_PROGRESS_BASE, lastPush: { ...LAST_PUSH_4_DE_7, pipeline } };
}

function problem(status: number, code: string) {
  return Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

const fetchMock = vi.fn<typeof fetch>();

/** Responde por rota; `GET` devolve o estado atual, que cada teste troca para simular o servidor. */
function serve(initial: ChallengeState, posts: Record<string, () => Response> = {}) {
  let current = initial;
  fetchMock.mockImplementation(async (input) => {
    const request = input as Request;
    const path = new URL(request.url).pathname.replace('/api/v1/attempts/current/challenge', '') || '/';
    if (request.method === 'GET') {
      return Response.json(current);
    }
    const handler = posts[path];
    return handler ? handler() : problem(500, 'UNEXPECTED');
  });
  return {
    set(next: ChallengeState) {
      current = next;
    },
  };
}

function calls(method: string) {
  return fetchMock.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => request.method === method)
    .map((request) => new URL(request.url).pathname.replace('/api/v1/attempts/current/challenge', '') || '/');
}

async function renderChallenge(search: { github?: string; code?: string } = {}) {
  const page = await ChallengePage({ searchParams: Promise.resolve(search) });
  render(
    <NextIntlClientProvider locale="pt" messages={await getMessages('pt')}>
      {page}
    </NextIntlClientProvider>,
  );
}

describe('tela do code challenge', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    replace.mockReset();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('CHAL-01 sem GitHub conectado bloqueia o início e oferece conectar', async () => {
    serve({ ...DESAFIO_TERMO, githubLogin: null });
    await renderChallenge();

    const connect = await screen.findByRole('link', { name: 'Conectar GitHub' });
    expect(connect).toHaveAttribute('href', '/api/v1/github/connect?returnTo=%2Fattempt%2Fchallenge');
    expect(screen.queryByRole('button', { name: /Iniciar desafio/ })).not.toBeInTheDocument();
  });

  it('GH-02 o retorno ?github=connected mostra o aviso e limpa a query', async () => {
    window.history.replaceState(null, '', '/attempt/challenge?github=connected');
    serve(DESAFIO_TERMO);
    await renderChallenge({ github: 'connected' });

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('GitHub conectado.', expect.anything()));
    expect(window.location.search).toBe('');
    expect(window.location.pathname).toBe('/attempt/challenge');
  });

  it.each([
    ['GITHUB_OAUTH_FAILED', 'Não foi possível conectar ao GitHub'],
    ['GITHUB_IN_USE', 'Esta conta do GitHub já está em uso.'],
  ])('GH-03 o retorno ?github=error&code=%s mostra o aviso e deixa conectar de novo', async (code, message) => {
    window.history.replaceState(null, '', `/attempt/challenge?github=error&code=${code}`);
    serve({ ...DESAFIO_TERMO, githubLogin: null });
    await renderChallenge({ github: 'error', code });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(message), expect.anything()));
    expect(window.location.search).toBe('');
    expect(await screen.findByRole('link', { name: 'Conectar GitHub' })).toBeInTheDocument();
  });

  it('CHAL-02 o termo precisa ser aceito e "Iniciar desafio" envia acceptTerms', async () => {
    serve(DESAFIO_TERMO, { '/start': () => Response.json(DESAFIO_CRIANDO_REPO, { status: 202 }) });
    await renderChallenge();

    const start = await screen.findByRole('button', { name: /Iniciar desafio/ });
    expect(start).toBeDisabled();
    expect(screen.getByText('anaribeiro', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(start).toBeEnabled();
    fireEvent.click(start);

    expect(await screen.findByText('Criando o repositório na sua conta do GitHub…')).toBeInTheDocument();
    const post = fetchMock.mock.calls.map(([input]) => input as Request).find((r) => r.method === 'POST')!;
    expect(new URL(post.url).pathname).toBe('/api/v1/attempts/current/challenge/start');
    expect(await post.json()).toEqual({ acceptTerms: true });
  });

  it('CHAL-05 criando o repositório mostra o andamento e, pronto, o tempo restante sem o prazo antes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve(DESAFIO_CRIANDO_REPO);
    await renderChallenge();

    expect(await screen.findByText('Criando o repositório na sua conta do GitHub…')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();

    server.set(CODE_CHALLENGE);
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));

    expect(await screen.findByRole('heading', { name: 'Etapa 2 de 3' })).toBeInTheDocument();
    // deadlineAt - serverTime = 38:12, qualquer que seja o relógio do navegador.
    expect(screen.getByRole('timer')).toHaveTextContent('38:12');
  });

  it('CHAL-06 erro na criação mostra a mensagem do GitHub e "Tentar de novo" refaz sem prazo', async () => {
    serve(DESAFIO_ERRO_REPO, { '/retry-provision': () => Response.json(DESAFIO_CRIANDO_REPO, { status: 202 }) });
    await renderChallenge();

    expect(
      await screen.findByText('Repository creation failed: name already exists on this account'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Criando o repositório na sua conta do GitHub…')).toBeInTheDocument();
    expect(calls('POST')).toEqual(['/retry-provision']);
  });

  it('erro ao iniciar o desafio mostra a mensagem do termo em toast, e não a chave da tradução', async () => {
    serve(DESAFIO_TERMO, { '/start': () => problem(500, 'INTERNAL') });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Iniciar desafio/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Não foi possível iniciar o desafio.',
        expect.objectContaining({ description: 'Tente de novo.' }),
      ),
    );
  });

  it('erro ao tentar criar o repositório de novo mostra a mensagem da criação em toast', async () => {
    serve(DESAFIO_ERRO_REPO, { '/retry-provision': () => problem(500, 'INTERNAL') });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Não foi possível tentar de novo.',
        expect.objectContaining({ description: 'Tente mais uma vez.' }),
      ),
    );
  });

  it('CHAL-21 503 ao enviar sem push avisa que o GitHub não respondeu e deixa reenviar', async () => {
    serve(CODE_CHALLENGE, { '/steps/2/submit': () => problem(503, 'SERVICE_UNAVAILABLE') });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: /Enviar etapa 2/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'O GitHub não respondeu e nada foi gasto.',
        expect.objectContaining({ description: 'Tente enviar de novo em instantes.' }),
      ),
    );
    expect(screen.getByRole('button', { name: /Enviar etapa 2/ })).toBeEnabled();
  });

  it('com as 3 etapas aceitas some o "Enviar etapa" e sobra o "Finalizar desafio"', async () => {
    serve({
      ...CODE_CHALLENGE,
      currentStep: 3,
      steps: [STEP_1_DONE, { ...STEP_1_DONE, number: 2 }, { ...STEP_1_DONE, number: 3 }],
    });
    await renderChallenge();

    expect(await screen.findByRole('button', { name: 'Finalizar desafio' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar etapa/ })).not.toBeInTheDocument();
  });

  it('409 STEP_NOT_CURRENT ao enviar recarrega o estado em vez de mostrar erro', async () => {
    const server = serve(CODE_CHALLENGE, { '/steps/2/submit': () => problem(409, 'STEP_NOT_CURRENT') });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: /Enviar etapa 2/ }));
    server.set(AGUARDANDO_PIPELINE);

    expect(await screen.findByText('Aguardando pipeline')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('409 STAGE_NOT_AVAILABLE (tentativa ainda na teoria) volta ao dashboard, sem tela de erro', async () => {
    fetchMock.mockResolvedValue(problem(409, 'STAGE_NOT_AVAILABLE'));
    await renderChallenge();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('erro ao enviar a etapa mostra a mensagem do envio em toast', async () => {
    serve(CODE_CHALLENGE, { '/steps/2/submit': () => problem(500, 'INTERNAL') });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: /Enviar etapa 2/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Não foi possível concluir a ação.',
        expect.objectContaining({ description: 'Tente de novo.' }),
      ),
    );
  });

  it('CHAL-05 mostra as três etapas com o estado de cada uma e os arquivos permitidos da atual', async () => {
    serve(CODE_CHALLENGE);
    await renderChallenge();

    await screen.findByRole('heading', { name: 'Etapa 2 de 3' });
    expect(screen.getByRole('link', { name: /Abrir no GitHub/ })).toHaveAttribute('href', REPO.url);
    expect(screen.getByText('Concluída')).toBeInTheDocument();
    expect(screen.getByText('Bloqueada')).toBeInTheDocument();
    expect(screen.getByText('src/answer.py')).toBeInTheDocument();
    expect(screen.getByText('4 de 7 passando')).toBeInTheDocument();
  });

  it('CHAL-10 envio recusado lista os arquivos proibidos e o comando para desfazer', async () => {
    serve(ENVIO_RECUSADO);
    await renderChallenge();

    expect(await screen.findByText('Envio recusado: 2 arquivos fora do escopo da etapa 2')).toBeInTheDocument();
    expect(screen.getByText('.github/workflows/grade.yml')).toBeInTheDocument();
    expect(screen.getByText('tests/test_step2_citations.py')).toBeInTheDocument();
    expect(screen.getByText('git checkout 51c0e9a -- .github tests/test_step2_citations.py')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Etapa 2 de 3' })).toBeInTheDocument();
  });

  it('CHAL-11 aguardando pipeline mostra o aviso e segue consultando até a decisão', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve(AGUARDANDO_PIPELINE);
    await renderChallenge();

    expect(await screen.findByText('Aguardando pipeline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enviar etapa 2/ })).toBeDisabled();

    server.set(ETAPA_RECUSADA_TESTES);
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));

    await waitFor(() => expect(screen.queryByText('Aguardando pipeline')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Enviar etapa 2/ })).toBeEnabled();
  });

  it('CHAL-13 etapa recusada pelos testes lista os nomes dos que falharam', async () => {
    serve(ETAPA_RECUSADA_TESTES);
    await renderChallenge();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Envio recusado: 3 testes falharam na etapa 2');
    for (const name of ['test_multi_chunk_citation', 'test_seed_fields', 'test_max_tokens']) {
      expect(alert).toHaveTextContent(name);
    }
    expect(alert).not.toHaveTextContent('test_schema_valid');
  });

  it('CHAL-24 sem run do pipeline mostra "Pipeline não encontrado para este commit" e mantém a etapa em andamento', async () => {
    serve(PIPELINE_NAO_ENCONTRADO);
    await renderChallenge();

    expect(await screen.findByText('Pipeline não encontrado para este commit')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Etapa 2 de 3' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enviar etapa 2/ })).toBeEnabled();
  });

  it('CHAL-09 "Enviar etapa" pede a avaliação da etapa atual, sem enviar nota nem resultado', async () => {
    const server = serve(CODE_CHALLENGE, { '/steps/2/submit': () => Response.json(submission({}), { status: 202 }) });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: /Enviar etapa 2/ }));
    server.set(AGUARDANDO_PIPELINE);

    expect(await screen.findByText('Aguardando pipeline')).toBeInTheDocument();
    expect(calls('POST')).toEqual(['/steps/2/submit']);
    const post = fetchMock.mock.calls.map(([input]) => input as Request).find((r) => r.method === 'POST')!;
    expect(await post.text()).toBe('');
  });

  it('CHAL-17 "Finalizar desafio" só chama a API depois da confirmação', async () => {
    const server = serve(CODE_CHALLENGE, { '/finish': () => Response.json(DESAFIO_ENCERRADO, { status: 202 }) });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar desafio' }));
    expect(screen.getByText(/1 de 3 etapas concluídas/)).toBeInTheDocument();
    expect(calls('POST')).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByRole('button', { name: 'Finalizar desafio' })).toBeInTheDocument();
    expect(calls('POST')).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Finalizar desafio' }));
    server.set(DESAFIO_ENCERRADO);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e finalizar' }));

    expect(await screen.findByText('Desafio encerrado')).toBeInTheDocument();
    expect(calls('POST')).toEqual(['/finish']);
  });

  it('CHAL-17 encerrado mostra o motivo, as etapas concluídas e a pontuação dos testes enquanto analisa', async () => {
    serve(DESAFIO_ENCERRADO);
    await renderChallenge();

    expect(await screen.findByText('Desafio encerrado')).toBeInTheDocument();
    expect(screen.getByText('1 de 3 etapas concluídas')).toBeInTheDocument();
    expect(screen.getByText('20 de 60 pontos nos testes')).toBeInTheDocument();
    expect(screen.getByText('Analisando o código da sua solução…')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('aprovado no desafio segue para a análise', async () => {
    serve({ ...DESAFIO_ENCERRADO, status: 'PASSED' });
    await renderChallenge();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/attempt/analysis'));
  });

  it('ATT-06 1ª reprovação mostra a tela de refazer com as tentativas da etapa e o resumo do desafio', async () => {
    serve(DESAFIO_REFAZER);
    await renderChallenge();

    expect(
      await screen.findByRole('heading', { name: 'Seu code challenge ficou abaixo do mínimo de 60.' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Tentativas nesta etapa').nextElementSibling).toHaveTextContent('1 de 2');
    expect(screen.getByText('Etapas concluídas').nextElementSibling).toHaveTextContent('1 de 3');
    expect(screen.getByText('Pontos nos testes').nextElementSibling).toHaveTextContent('20 de 60');
    expect(screen.getByText(/cria um repositório novo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refazer o desafio' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/dashboard');
  });

  it('ATT-06 1ª reprovação não redireciona ao dashboard, que mandaria de volta para o desafio', async () => {
    serve(DESAFIO_REFAZER);
    await renderChallenge();

    await screen.findByRole('button', { name: 'Refazer o desafio' });
    expect(replace).not.toHaveBeenCalled();
    expect(calls('POST')).toEqual([]);
  });

  it('CHAL-19 "Refazer o desafio" passa pelo termo e o aceite chama o start com acceptTerms', async () => {
    serve(DESAFIO_REFAZER, {
      '/start': () => Response.json({ ...DESAFIO_CRIANDO_REPO, tryNumber: 2 }, { status: 202 }),
    });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: 'Refazer o desafio' }));
    const start = screen.getByRole('button', { name: /Iniciar desafio/ });
    expect(start).toBeDisabled();
    expect(calls('POST')).toEqual([]);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(start);

    expect(await screen.findByText('Criando o repositório na sua conta do GitHub…')).toBeInTheDocument();
    expect(calls('POST')).toEqual(['/start']);
    const post = fetchMock.mock.calls.map(([input]) => input as Request).find((r) => r.method === 'POST')!;
    expect(await post.json()).toEqual({ acceptTerms: true });
    expect(replace).not.toHaveBeenCalled();
  });

  it('ATT-07 2ª reprovação segue para o resultado da tentativa', async () => {
    serve({ ...DESAFIO_REFAZER, status: 'FAILED', tryNumber: 2 });
    await renderChallenge();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/attempt/result'));
    expect(replace).not.toHaveBeenCalledWith('/dashboard');
  });

  it('sem tentativa ativa volta ao dashboard', async () => {
    fetchMock.mockResolvedValue(problem(404, 'NO_ACTIVE_ATTEMPT'));
    await renderChallenge();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('falha ao carregar mostra o erro e "Tentar de novo" consulta outra vez', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await renderChallenge();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar o desafio.');
    serve(CODE_CHALLENGE);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('heading', { name: 'Etapa 2 de 3' })).toBeInTheDocument();
  });

  it('CHAL-11 uma consulta em segundo plano que falha não para o acompanhamento do pipeline', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let failNext = false;
    let current: ChallengeState = AGUARDANDO_PIPELINE;
    fetchMock.mockImplementation(async () => {
      if (failNext) {
        failNext = false;
        throw new Error('offline');
      }
      return Response.json(current);
    });
    await renderChallenge();
    expect(await screen.findByText('Aguardando pipeline')).toBeInTheDocument();

    failNext = true;
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));
    // A falha não troca a tela por um erro.
    expect(screen.getByText('Aguardando pipeline')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    current = ETAPA_RECUSADA_TESTES;
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));

    await waitFor(() => expect(screen.queryByText('Aguardando pipeline')).not.toBeInTheDocument());
  });

  it('CHAL-17 uma consulta que sai antes do encerramento e volta depois não desfaz o estado encerrado', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let releaseStalePoll: (response: Response) => void = () => {};
    let gets = 0;
    fetchMock.mockImplementation(async (input) => {
      const request = input as Request;
      if (request.method === 'POST') {
        return Response.json(DESAFIO_ENCERRADO, { status: 202 });
      }
      gets += 1;
      if (gets === 2) {
        // A consulta em segundo plano fica pendurada até o teste soltá-la.
        return new Promise<Response>((resolve) => {
          releaseStalePoll = resolve;
        });
      }
      return Response.json(AGUARDANDO_PIPELINE);
    });
    await renderChallenge();
    await screen.findByText('Aguardando pipeline');

    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar desafio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e finalizar' }));
    expect(await screen.findByText('Desafio encerrado')).toBeInTheDocument();

    await act(async () => releaseStalePoll(Response.json(AGUARDANDO_PIPELINE)));

    expect(screen.getByText('Desafio encerrado')).toBeInTheDocument();
    expect(screen.queryByText('Aguardando pipeline')).not.toBeInTheDocument();
  });

  it('ATT-09 pausado esconde Enviar etapa e Finalizar e mostra o tempo congelado, sem relógio correndo', async () => {
    serve(DESAFIO_PAUSADO);
    await renderChallenge();

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(screen.getByText('46:00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar etapa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finalizar desafio' })).not.toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
  });

  it('ATT-10 encerrado e pausado mostra a pausa em vez de "Analisando" e para de consultar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve(DESAFIO_ENCERRADO_PAUSADO);
    await renderChallenge();

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(screen.queryByText('Analisando o código da sua solução…')).not.toBeInTheDocument();
    expect(screen.queryByText('Tempo congelado:')).not.toBeInTheDocument();
    const before = fetchMock.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS * 3));

    expect(fetchMock.mock.calls.length).toBe(before);
    expect(replace).not.toHaveBeenCalled();
  });

  it('409 ATTEMPT_PAUSED ao enviar a etapa recarrega e mostra a pausa, sem toast de erro', async () => {
    const server = serve(CODE_CHALLENGE, { '/steps/2/submit': () => problem(409, 'ATTEMPT_PAUSED') });
    await renderChallenge();

    const submit = await screen.findByRole('button', { name: 'Enviar etapa 2' });
    server.set(DESAFIO_PAUSADO);
    fireEvent.click(submit);

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('CHAL-12 mostra o pipeline do último push na fila, em execução ou sem resultado confiável', async () => {
    serve(withPipeline({ status: 'PENDING', steps: [] }));
    await renderChallenge();
    expect(await screen.findByText('O pipeline do último push está na fila…')).toBeInTheDocument();
  });

  it.each([
    [{ status: 'RUNNING', steps: [] }, 'O pipeline do último push está rodando…'],
    [{ status: 'NOT_FOUND', steps: [] }, 'Não há resultado confiável do pipeline para este push. Faça um novo push e aguarde.'],
    [{ status: 'COMPLETED', steps: [] }, 'O pipeline terminou, mas não trouxe testes desta etapa.'],
  ] as const)('CHAL-12 pipeline %j mostra "%s"', async (pipeline, message) => {
    serve(withPipeline({ status: pipeline.status, steps: [] }));
    await renderChallenge();
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('CHAL-12 pipeline concluído mostra os testes da etapa atual logo após o push', async () => {
    serve(CODE_CHALLENGE);
    await renderChallenge();

    expect(await screen.findByText('4 de 7 passando')).toBeInTheDocument();
    expect(screen.getByText('test_multi_chunk_citation')).toBeInTheDocument();
  });

  it('CHAL-17 finalizar com o servidor ainda IN_PROGRESS (202 na fila) segue consultando até a análise', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // A resposta do `finish` é o estado de antes do `challenge.close` rodar: ainda `IN_PROGRESS`.
    const server = serve(CODE_CHALLENGE, { '/finish': () => Response.json(CODE_CHALLENGE, { status: 202 }) });
    await renderChallenge();

    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar desafio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e finalizar' }));

    // A confirmação sai da tela e as ações ficam travadas enquanto o servidor encerra.
    expect(await screen.findByText('Encerrando o desafio…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar e finalizar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar etapa 2' })).toBeDisabled();

    server.set(DESAFIO_ENCERRADO);
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));
    expect(await screen.findByText('Desafio encerrado')).toBeInTheDocument();

    server.set({ ...DESAFIO_ENCERRADO, status: 'PASSED' });
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/attempt/analysis'));
  });

  it('CHAL-17 o 202 do finish ainda IN_PROGRESS não deixa a tela parada se o servidor encerra depois', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve(CODE_CHALLENGE, { '/finish': () => Response.json(CODE_CHALLENGE, { status: 202 }) });
    await renderChallenge();
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar desafio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e finalizar' }));
    await screen.findByText('Encerrando o desafio…');

    // Direto para `PASSED`, como no teste real: a análise terminou antes da próxima consulta.
    server.set({ ...DESAFIO_ENCERRADO, status: 'PASSED' });
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS));

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/attempt/analysis'));
  });

  it('não consulta de novo nos estados em que só o candidato muda algo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve(CODE_CHALLENGE);
    await renderChallenge();

    await screen.findByRole('heading', { name: 'Etapa 2 de 3' });
    const before = fetchMock.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(CHALLENGE_POLL_MS * 3));

    expect(fetchMock.mock.calls.length).toBe(before);
  });
});
