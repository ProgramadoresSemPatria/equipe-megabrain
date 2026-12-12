import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import DashboardPage from './page';
import { toast } from 'sonner';

// As datas saem no fuso do navegador; o teste fixa o fuso.
process.env.TZ = 'UTC';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ push: vi.fn() }) }));

const fetchMock = vi.fn<typeof fetch>();

type Me = Schemas['Me'];

// Espelham os exemplos nomeados de `GET /v1/me` em backend/contracts/api.openapi.yaml;
// o tipo `Me` gerado do contrato barra qualquer divergência de formato.
const USER = { id: '0f1e2d3c-4b5a-4968-8776-655443322110', name: 'Ana Ribeiro', email: 'ana@example.com', role: 'USER' } as const;

const ATTEMPT: NonNullable<Me['activeAttempt']> = {
  id: '7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f',
  track: 'AI_ENGINEER',
  status: 'CHALLENGE',
  pausedFrom: null,
  paused: null,
  startedAt: '2026-12-12T13:58:00Z',
  currentStage: 'CHALLENGE',
  nextDeadlineAt: '2026-12-12T15:36:00Z',
  stages: {
    theory: { state: 'PASSED', tryNumber: 1, maxTries: 2, score: 87, progress: null },
    challenge: { state: 'IN_PROGRESS', tryNumber: 1, maxTries: 2, score: null, progress: { current: 2, total: 3 } },
    defense: { state: 'LOCKED', tryNumber: 0, maxTries: 2, score: null, progress: null },
  },
  challenge: {
    currentStep: 2,
    totalSteps: 3,
    repoFullName: 'anaribeiro/skillproof-ai-engineer-7f3k',
    lastPush: null,
  },
};

const NONE: Me = {
  user: USER,
  github: { login: 'anaribeiro' },
  activeAttempt: null,
  cooldownUntil: null,
  certificate: null,
  eligibility: { canStart: true, blockedReason: null, until: null },
  serverTime: '2026-12-12T13:57:00Z',
};

const EM_ANDAMENTO: Me = {
  ...NONE,
  activeAttempt: ATTEMPT,
  eligibility: { canStart: false, blockedReason: 'ATTEMPT_ACTIVE', until: null },
  serverTime: '2026-12-12T14:57:48Z',
};

const CARENCIA: Me = {
  ...NONE,
  cooldownUntil: '2026-12-15T15:44:00Z',
  eligibility: { canStart: false, blockedReason: 'COOLDOWN', until: '2026-12-15T15:44:00Z' },
  serverTime: '2026-12-12T16:00:00Z',
};

const CERTIFICADO: Me = {
  ...NONE,
  certificate: {
    code: 'SKP-7F3K-Q9DM',
    track: 'AI_ENGINEER',
    status: 'VALID',
    issuedAt: '2026-12-12T16:00:00Z',
    expiresAt: '2028-12-12T16:00:00Z',
    finalScore: 83,
    verifyUrl: 'https://skillproof.dev/verify/SKP-7F3K-Q9DM',
  },
  eligibility: { canStart: false, blockedReason: 'CERTIFIED', until: null },
  serverTime: '2026-12-12T16:00:00Z',
};

const PAUSADA: Me = {
  ...EM_ANDAMENTO,
  activeAttempt: {
    ...ATTEMPT,
    status: 'PAUSED',
    pausedFrom: 'ANALYZING',
    paused: { since: '2026-12-12T15:36:30Z', frozenRemainingSeconds: null },
    nextDeadlineAt: null,
  },
  serverTime: '2026-12-12T15:37:00Z',
};

async function renderDashboard(search: { github?: string; code?: string } = {}) {
  const page = await DashboardPage({ searchParams: Promise.resolve(search) });
  render(
    <NextIntlClientProvider locale="pt" messages={await getMessages('pt')}>
      {page}
    </NextIntlClientProvider>,
  );
}

describe('dashboard', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    fetchMock.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('pede /v1/me e mostra o carregamento até a resposta', async () => {
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard();

    expect(screen.getByRole('status')).toHaveTextContent('Carregando');
    await screen.findByText('Escolher trilha');
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe('/api/v1/me');
  });

  it('sem tentativa leva à escolha da trilha', async () => {
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard();

    expect(await screen.findByText('Olá, Ana. Escolha uma trilha para começar.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Escolher trilha' })).toHaveAttribute('href', '/tracks');
  });

  it('em andamento mostra a etapa, o prazo do servidor, a nota da teoria e o repositório', async () => {
    fetchMock.mockResolvedValue(Response.json(EM_ANDAMENTO));
    await renderDashboard();

    expect(
      await screen.findByText(/Sua certificação AI Engineer está na etapa 2 de 3 do code challenge/),
    ).toBeInTheDocument();
    // 15:36:00 menos 14:57:48 do servidor
    expect(screen.getByRole('timer')).toHaveTextContent('38:12');
    expect(screen.getByRole('link', { name: 'Continuar code challenge' })).toHaveAttribute(
      'href',
      '/attempt/challenge',
    );
    expect(screen.getByText('87')).toBeInTheDocument();
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir no GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
    );
  });

  it('no caso normal o CTA continua a etapa e não mostra o aviso de refazer', async () => {
    fetchMock.mockResolvedValue(Response.json(EM_ANDAMENTO));
    await renderDashboard();

    expect(await screen.findByRole('link', { name: 'Continuar code challenge' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Refazer/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/não atingiu o mínimo/)).not.toBeInTheDocument();
  });

  it.each([
    ['THEORY', 'THEORY', 'theory', 'Refazer avaliação teórica', '/attempt/theory'],
    ['CHALLENGE', 'CHALLENGE', 'challenge', 'Refazer code challenge', '/attempt/challenge'],
    ['ANALYZING', 'CHALLENGE', 'challenge', 'Refazer code challenge', '/attempt/analysis'],
    ['DEFENSE', 'DEFENSE', 'defense', 'Refazer defesa técnica', '/attempt/defense'],
    ['EVALUATING', 'DEFENSE', 'defense', 'Refazer defesa técnica', '/attempt/defense'],
  ] as const)(
    'ATT-06 com a etapa de %s em RETRY_AVAILABLE o CTA vira "Refazer" e leva à rota da etapa',
    async (status, currentStage, key, cta, href) => {
      const attempt: NonNullable<Me['activeAttempt']> = {
        ...ATTEMPT,
        status,
        currentStage,
        stages: {
          ...ATTEMPT.stages,
          [key]: { state: 'RETRY_AVAILABLE', tryNumber: 1, maxTries: 2, score: 48, progress: null },
        },
      };
      fetchMock.mockResolvedValue(Response.json({ ...EM_ANDAMENTO, activeAttempt: attempt }));
      await renderDashboard();

      expect(await screen.findByRole('link', { name: cta })).toHaveAttribute('href', href);
      expect(screen.queryByRole('link', { name: /^Continuar/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Sua 1ª tentativa nesta etapa não atingiu o mínimo/)).toBeInTheDocument();
    },
  );

  it('em andamento a contagem regressiva anda de segundo em segundo e para em zero', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockResolvedValue(Response.json({ ...EM_ANDAMENTO, serverTime: '2026-12-12T15:35:58Z' }));
    await renderDashboard();

    expect(await screen.findByRole('timer')).toHaveTextContent('00:02');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('00:00');
  });

  it('ATT-03 em carência mostra a data e hora de fim e bloqueia a nova tentativa', async () => {
    fetchMock.mockResolvedValue(Response.json(CARENCIA));
    await renderDashboard();

    expect(
      await screen.findByText(/Você pode começar uma nova tentativa em 15 de dez\. de 2026/),
    ).toHaveTextContent('15:44');
    expect(screen.getByRole('button', { name: 'Começar nova tentativa' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Escolher trilha' })).not.toBeInTheDocument();
  });

  it('certificado emitido mostra código, nota final e o link de verificação, e copia o link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    fetchMock.mockResolvedValue(Response.json(CERTIFICADO));
    await renderDashboard();

    expect(await screen.findByText('Sua certificação AI Engineer foi emitida.')).toBeInTheDocument();
    expect(screen.getAllByText('SKP-7F3K-Q9DM').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Ver certificado' })).toHaveAttribute('href', '/certificate');

    fireEvent.click(screen.getByRole('button', { name: 'Copiar link de verificação' }));
    expect(await screen.findByRole('button', { name: 'Link copiado' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('https://skillproof.dev/verify/SKP-7F3K-Q9DM');
  });

  it('ATT-09 pausada mostra a mensagem de pausa e nenhum prazo correndo', async () => {
    fetchMock.mockResolvedValue(Response.json(PAUSADA));
    await renderDashboard();

    expect(await screen.findByText('Sua avaliação está pausada')).toBeInTheDocument();
    expect(
      screen.getByText(/Sua avaliação está pausada por um problema técnico; nenhuma nota foi perdida/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
  });

  it.each([
    ['CHALLENGE', '/attempt/challenge'],
    ['ANALYZING', '/attempt/analysis'],
    ['DEFENSE', '/attempt/defense'],
    ['EVALUATING', '/attempt/defense'],
  ] as const)('ATT-09 pausada a partir de %s leva para %s, e não sempre para a análise', async (pausedFrom, href) => {
    fetchMock.mockResolvedValue(
      Response.json({
        ...PAUSADA,
        activeAttempt: { ...PAUSADA.activeAttempt, pausedFrom },
      }),
    );
    await renderDashboard();

    const link = await screen.findByRole('link', { name: 'Ver tentativa' });
    expect(link).toHaveAttribute('href', href);
  });

  it('um erro ao carregar mostra o aviso e permite tentar de novo', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('rede'));
    fetchMock.mockResolvedValueOnce(Response.json(NONE));
    await renderDashboard();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o seu painel.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Escolher trilha')).toBeInTheDocument();
  });

  it('GH-02 o retorno ?github=connected mostra o aviso de sucesso', async () => {
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard({ github: 'connected' });

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('GitHub conectado.', expect.anything()));
    await screen.findByText('Escolher trilha');
  });

  it('GH-03 o retorno ?github=error mostra "Não foi possível conectar ao GitHub"', async () => {
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard({ github: 'error', code: 'GITHUB_OAUTH_FAILED' });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Não foi possível conectar ao GitHub'), expect.anything()),
    );
    await screen.findByText('Escolher trilha');
  });

  it('GH-04 o retorno ?github=error&code=GITHUB_IN_USE explica que a conta já está vinculada', async () => {
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard({ github: 'error', code: 'GITHUB_IN_USE' });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Esta conta do GitHub já está em uso.', expect.anything()),
    );
    await screen.findByText('Escolher trilha');
  });

  it('GH-02 depois do aviso a query ?github= sai da URL', async () => {
    window.history.replaceState(null, '', '/dashboard?github=error&code=GITHUB_IN_USE');
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard({ github: 'error', code: 'GITHUB_IN_USE' });

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(window.location.search).toBe('');
    expect(window.location.pathname).toBe('/dashboard');
  });

  it('um valor desconhecido em ?github= não mostra aviso nem mexe na URL', async () => {
    window.history.replaceState(null, '', '/dashboard?github=foo');
    fetchMock.mockResolvedValue(Response.json(NONE));
    await renderDashboard({ github: 'foo' });

    await screen.findByText('Escolher trilha');
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?github=foo');
  });
});
