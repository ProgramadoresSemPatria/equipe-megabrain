import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import AdminAttemptPage from './page';
import { toast } from 'sonner';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/attempts/7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f',
  useRouter: () => ({ push: vi.fn() }),
}));

const fetchMock = vi.fn<typeof fetch>();

// `GET /v1/me` decide se a moldura admin aparece; não entra na contagem de chamadas de `fetchMock`.
let meRole: 'ADMIN' | 'USER' = 'ADMIN';
function fetchWithMe(input: RequestInfo | URL, init?: RequestInit) {
  if (new URL((input as Request).url).pathname.endsWith('/v1/me')) {
    return Promise.resolve(
      Response.json({
        user: { id: '0f1e2d3c-4b5a-4968-8776-655443322110', name: 'Admin', email: 'admin@example.com', role: meRole },
      }),
    );
  }
  return fetchMock(input, init);
}

const ID = '7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f';
const USER_ID = '0f1e2d3c-4b5a-4968-8776-655443322110';

// Espelha o exemplo `admin-detalhe` de `GET /v1/admin/attempts/{id}` em backend/contracts/api.openapi.yaml.
const DETALHE: Schemas['AdminAttemptDetail'] = {
  id: ID,
  user: { id: USER_ID, name: 'Ana Ribeiro', email: 'ana@example.com', cooldownUntil: null },
  track: 'AI_ENGINEER',
  status: 'APPROVED',
  pausedFrom: null,
  createdAt: '2026-12-12T13:58:00Z',
  updatedAt: '2026-12-12T15:44:00Z',
  endedAt: '2026-12-12T15:44:00Z',
  stageTries: { theory: 1, challenge: 1, defense: 1 },
  scores: { theory: 87, challenge: 78, defense: 86, final: 83 },
  certificate: { code: 'SKP-7F3K-Q9DM', status: 'VALID', revokedAt: null, revokeReason: null },
  repoUrl: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
  signals: {
    summary: [
      { kind: 'TAB_SWITCH', stage: 'THEORY', count: 3, refs: [4, 9, 11] },
      { kind: 'PASTE_ATTEMPT', stage: 'DEFENSE', count: 2, refs: [2, 5] },
      { kind: 'CONCENTRATED_COMMIT', stage: 'CHALLENGE', count: 1, refs: [], detail: { commitSharePercent: 84 } },
    ],
    items: [],
  },
  alerts: [
    {
      id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      kind: 'AI_UNAVAILABLE',
      message: 'Serviço de IA sem resposta após 3 tentativas',
      createdAt: '2026-12-12T15:36:00Z',
      resolvedAt: '2026-12-12T15:39:00Z',
    },
  ],
  llmCostUsdMicros: 24000,
  timeline: [],
};

const FUTURO = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
const PAUSADA: Schemas['AdminAttemptDetail'] = {
  ...DETALHE,
  status: 'PAUSED',
  pausedFrom: 'DEFENSE',
  certificate: null,
  scores: { theory: 87, challenge: 78, defense: null, final: null },
};

function problem(status: number, code: string) {
  return Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

async function renderDetail() {
  render(
    <NextIntlClientProvider locale="pt" messages={await getMessages('pt')}>
      {await AdminAttemptPage({ params: Promise.resolve({ id: ID }) })}
    </NextIntlClientProvider>,
  );
}

function request(index: number) {
  return fetchMock.mock.calls[index]?.[0] as Request;
}

describe('detalhe da tentativa no admin', () => {
  beforeEach(() => {
    meRole = 'ADMIN';
    vi.stubGlobal('fetch', fetchWithMe);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    vi.unstubAllGlobals();
  });

  it('ADM-02 mostra notas, sinais agrupados e alertas técnicos', async () => {
    fetchMock.mockResolvedValue(Response.json(DETALHE));
    await renderDetail();

    expect(await screen.findByRole('heading', { name: 'Ana Ribeiro' })).toBeInTheDocument();
    expect(screen.getByText('SKP-7F3K-Q9DM')).toBeInTheDocument();
    expect(screen.getByText('Troca de aba durante a teoria')).toBeInTheDocument();
    expect(screen.getByText('3 vezes, nas questões 4, 9 e 11')).toBeInTheDocument();
    expect(screen.getByText('Tentativa de colar durante a defesa')).toBeInTheDocument();
    expect(screen.getByText('2 vezes, nas perguntas 2 e 5')).toBeInTheDocument();
    expect(screen.getByText('Um commit com 84% das linhas do diff final')).toBeInTheDocument();
    expect(screen.getByText('Serviço de IA sem resposta')).toBeInTheDocument();
    expect(screen.getByText('Serviço de IA sem resposta após 3 tentativas')).toBeInTheDocument();
    const scores = within(screen.getByRole('region', { name: 'Notas' }));
    expect(scores.getByText('83')).toBeInTheDocument();
    expect(request(0).url).toContain(`/api/v1/admin/attempts/${ID}`);
  });

  it.each([
    ['APPROVED', 83, 'text-pass'],
    ['FAILED', 41, 'text-fail'],
    ['DEFENSE', null, null],
  ] as const)('a nota final de tentativa %s tem a cor do resultado', async (status, final, tone) => {
    fetchMock.mockResolvedValue(
      Response.json({ ...DETALHE, status, certificate: null, scores: { ...DETALHE.scores, final } }),
    );
    await renderDetail();

    const value = within(await screen.findByRole('region', { name: 'Notas' })).getByText('Final').nextElementSibling;
    expect(value).toHaveTextContent(final === null ? '–' : String(final));
    for (const color of ['text-pass', 'text-fail']) {
      if (color === tone) {
        expect(value).toHaveClass(color);
      } else {
        expect(value).not.toHaveClass(color);
      }
    }
  });

  it('ADM-02 mostra linha do tempo, tentativas por etapa, fim, repositório e custo de IA', async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        ...DETALHE,
        stageTries: { theory: 2, challenge: 1, defense: 3 },
        timeline: [
          { kind: 'ATTEMPT_STARTED', at: '2026-12-12T13:58:00Z', data: { track: 'AI_ENGINEER' } },
          { kind: 'THEORY_DONE', at: '2026-12-12T14:20:00Z', data: { score: 87 } },
          { kind: 'STEP_ACCEPTED', at: '2026-12-12T14:50:00Z', data: { step: 2, sha: 'a1b2c3d4e5f6' } },
        ],
      }),
    );
    await renderDetail();
    await screen.findByRole('heading', { name: 'Ana Ribeiro' });

    const timeline = within(screen.getByRole('region', { name: 'Linha do tempo' }));
    expect(timeline.getAllByRole('listitem')).toHaveLength(3);
    expect(timeline.getByText('Tentativa iniciada na trilha AI Engineer')).toBeInTheDocument();
    expect(timeline.getByText('Teoria concluída com 87')).toBeInTheDocument();
    expect(timeline.getByText('Etapa 2 aceita no commit a1b2c3d')).toBeInTheDocument();

    const summary = within(screen.getByRole('region', { name: 'Tentativa' }));
    expect(summary.getByText('Teoria: 2')).toBeInTheDocument();
    expect(summary.getByText('Code challenge: 1')).toBeInTheDocument();
    expect(summary.getByText('Defesa: 3')).toBeInTheDocument();
    expect(summary.getByText('Encerrada em')).toBeInTheDocument();
    expect(summary.getByText(/US\$\s?0,024/)).toBeInTheDocument();
    const repo = summary.getByRole('link', { name: 'github.com/anaribeiro/skillproof-ai-engineer-7f3k' });
    expect(repo).toHaveAttribute('href', 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k');
    expect(repo).toHaveAttribute('rel', 'noopener noreferrer');
    expect(summary.queryByText('Carência até')).not.toBeInTheDocument();
  });

  it('repositório fora do GitHub por https vira texto, nunca link', async () => {
    fetchMock.mockResolvedValue(Response.json({ ...DETALHE, repoUrl: 'http://evil.example/x/y' }));
    await renderDetail();
    await screen.findByRole('heading', { name: 'Ana Ribeiro' });

    const summary = within(screen.getByRole('region', { name: 'Tentativa' }));
    expect(summary.getByText('http://evil.example/x/y')).toBeInTheDocument();
    expect(summary.queryByRole('link')).not.toBeInTheDocument();
  });

  it('tentativa em andamento e pausada mostra "Em andamento", a etapa da pausa e a carência', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ ...PAUSADA, endedAt: null, repoUrl: null, user: { ...PAUSADA.user, cooldownUntil: FUTURO } }),
    );
    await renderDetail();
    await screen.findByRole('heading', { name: 'Ana Ribeiro' });

    const summary = within(screen.getByRole('region', { name: 'Tentativa' }));
    expect(summary.getByText('Em andamento')).toBeInTheDocument();
    expect(summary.getByText('Pausada na etapa')).toBeInTheDocument();
    expect(summary.getByText('Defesa', { selector: 'dd' })).toBeInTheDocument();
    expect(summary.getByText('Carência até')).toBeInTheDocument();
    expect(summary.queryByText('Repositório')).not.toBeInTheDocument();
  });

  it('sem carência ativa não mostra "Zerar carência"', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(DETALHE));
    await renderDetail();
    await screen.findByRole('heading', { name: 'Ana Ribeiro' });
    expect(screen.queryByRole('button', { name: 'Zerar carência' })).not.toBeInTheDocument();
  });

  it('ADM-04 zerar a carência pede confirmação, chama a API, avisa e recarrega', async () => {
    const comCarencia = { ...DETALHE, user: { ...DETALHE.user, cooldownUntil: FUTURO } };
    fetchMock
      .mockResolvedValueOnce(Response.json(comCarencia))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(DETALHE));
    await renderDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Zerar carência' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Zerar a carência?' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.getByRole('button', { name: 'Zerar carência' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(request(1).method).toBe('POST');
    expect(request(1).url).toContain(`/api/v1/admin/users/${USER_ID}/reset-cooldown`);
    expect(toast.success).toHaveBeenCalledWith('Carência zerada.', expect.anything());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Zerar carência' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cancelar a confirmação não chama a API e devolve o foco ao botão', async () => {
    const comCarencia = { ...DETALHE, user: { ...DETALHE.user, cooldownUntil: FUTURO } };
    fetchMock.mockResolvedValue(Response.json(comCarencia));
    await renderDetail();

    const opener = await screen.findByRole('button', { name: 'Zerar carência' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ADM-03 revogar exige motivo: vazio não chama a API', async () => {
    fetchMock.mockResolvedValue(Response.json(DETALHE));
    await renderDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Revogar certificado' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Motivo'), { target: { value: '  ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Revogar certificado' }));

    expect(dialog.getByText('Informe o motivo, com pelo menos 3 caracteres.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ADM-03 com motivo envia à API e mostra o certificado revogado', async () => {
    const revogado = {
      ...DETALHE,
      certificate: {
        code: 'SKP-7F3K-Q9DM',
        status: 'REVOKED' as const,
        revokedAt: '2026-12-20T10:00:00Z',
        revokeReason: 'Defesa feita por outra pessoa.',
      },
    };
    fetchMock
      .mockResolvedValueOnce(Response.json(DETALHE))
      .mockResolvedValueOnce(
        Response.json({
          code: 'SKP-7F3K-Q9DM',
          status: 'REVOKED',
          revokedAt: '2026-12-20T10:00:00Z',
          revokeReason: 'Defesa feita por outra pessoa.',
        }),
      )
      .mockResolvedValueOnce(Response.json(revogado));
    await renderDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Revogar certificado' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Motivo'), { target: { value: ' Defesa feita por outra pessoa. ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Revogar certificado' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(request(1).method).toBe('POST');
    expect(request(1).url).toContain('/api/v1/admin/certificates/SKP-7F3K-Q9DM/revoke');
    expect(await request(1).json()).toEqual({ reason: 'Defesa feita por outra pessoa.' });
    expect(await screen.findByText(/Certificado revogado\. Motivo: Defesa feita por outra pessoa\./)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revogar certificado' })).not.toBeInTheDocument();
  });

  describe('modal de revogação (acessibilidade)', () => {
    async function openDialog() {
      fetchMock.mockResolvedValue(Response.json(DETALHE));
      await renderDetail();
      const opener = await screen.findByRole('button', { name: 'Revogar certificado' });
      opener.focus();
      fireEvent.click(opener);
      return { opener, dialog: screen.getByRole('dialog') };
    }

    it('foca o campo de motivo e deixa o resto da página inerte', async () => {
      const { dialog } = await openDialog();

      expect(within(dialog).getByLabelText('Motivo')).toHaveFocus();
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      const app = screen.getByRole('main').closest('body > div');
      expect(app).toHaveAttribute('inert');
      expect(dialog.closest('[inert]')).toBeNull();
    });

    it('Tab no último elemento volta ao primeiro e Shift+Tab no primeiro vai ao último', async () => {
      const { dialog } = await openDialog();
      const field = within(dialog).getByLabelText('Motivo');
      const confirm = within(dialog).getByRole('button', { name: 'Revogar certificado' });

      confirm.focus();
      fireEvent.keyDown(confirm, { key: 'Tab' });
      expect(field).toHaveFocus();

      fireEvent.keyDown(field, { key: 'Tab', shiftKey: true });
      expect(confirm).toHaveFocus();
    });

    it('Esc fecha mesmo com o foco fora do diálogo e devolve o foco a quem abriu', async () => {
      const { opener } = await openDialog();
      (document.activeElement as HTMLElement).blur();

      fireEvent.keyDown(document.body, { key: 'Escape' });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      expect(screen.getByRole('main').closest('body > div')).not.toHaveAttribute('inert');
    });
  });

  it('ALREADY_REVOKED fecha o modal, avisa e atualiza a tela atrás', async () => {
    const revogado = {
      ...DETALHE,
      certificate: {
        code: 'SKP-7F3K-Q9DM',
        status: 'REVOKED' as const,
        revokedAt: '2026-12-20T10:00:00Z',
        revokeReason: 'Revogado por outro admin.',
      },
    };
    fetchMock
      .mockResolvedValueOnce(Response.json(DETALHE))
      .mockResolvedValueOnce(problem(409, 'ALREADY_REVOKED'))
      .mockResolvedValueOnce(Response.json(revogado));
    await renderDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Revogar certificado' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Motivo'), { target: { value: 'Fraude confirmada' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Revogar certificado' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/Certificado revogado\. Motivo: Revogado por outro admin\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revogar certificado' })).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(
      'Este certificado já estava revogado.',
      expect.objectContaining({ description: 'A tela foi atualizada.' }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('cancelar fecha o modal sem chamar a API', async () => {
    fetchMock.mockResolvedValue(Response.json(DETALHE));
    await renderDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Revogar certificado' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ATT-10 tentativa pausada: retomar pede confirmação, avisa e atualiza', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(PAUSADA))
      .mockResolvedValueOnce(Response.json({ ...PAUSADA, status: 'DEFENSE', pausedFrom: null }))
      .mockResolvedValueOnce(Response.json({ ...PAUSADA, status: 'DEFENSE', pausedFrom: null }));
    await renderDetail();

    expect(screen.queryByRole('button', { name: 'Revogar certificado' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Retomar tentativa' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Retomar esta tentativa?' })).getByRole('button', { name: 'Retomar tentativa' }));

    await waitFor(() => expect(request(1).url).toContain(`/api/v1/admin/attempts/${ID}/resume`));
    expect(request(1).method).toBe('POST');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retomar tentativa' })).not.toBeInTheDocument(),
    );
    expect(toast.success).toHaveBeenCalledWith('Tentativa retomada.', expect.anything());
    // O botão que abriu o modal sumiu: o foco vai ao título, não cai no body.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  });

  it.each([
    [409, 'INVALID_TRANSITION', 'A tentativa não está mais pausada.'],
    [404, 'NOT_FOUND', 'Tentativa ou usuário não encontrado.'],
    [403, 'FORBIDDEN', 'Você não tem permissão para esta ação.'],
    [500, 'SERVICE_UNAVAILABLE', 'Não foi possível concluir a ação.'],
  ])('retomar recusado com %i %s mostra a mensagem do código e relê o estado', async (status, code, message) => {
    fetchMock
      .mockResolvedValueOnce(Response.json(PAUSADA))
      .mockResolvedValueOnce(problem(status, code))
      .mockResolvedValueOnce(Response.json(PAUSADA));
    await renderDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Retomar tentativa' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retomar tentativa' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message, expect.anything()));
    expect(toast.success).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ADM-05 quem não é admin não vê a moldura admin e a API de admin nem é chamada', async () => {
    meRole = 'USER';
    await renderDetail();

    expect(await screen.findByText('Esta área é só para administradores.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navegação do admin' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ADM-05 403 e 404 têm mensagem própria', async () => {
    fetchMock.mockResolvedValueOnce(problem(403, 'FORBIDDEN'));
    await renderDetail();
    expect(await screen.findByText('Esta área é só para administradores.')).toBeInTheDocument();
  });

  it('404 mostra tentativa não encontrada', async () => {
    fetchMock.mockResolvedValueOnce(problem(404, 'NOT_FOUND'));
    await renderDetail();
    expect(await screen.findByText('Tentativa não encontrada.')).toBeInTheDocument();
  });
});
