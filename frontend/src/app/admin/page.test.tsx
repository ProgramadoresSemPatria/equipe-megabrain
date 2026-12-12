import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import AdminPage from './page';

const push = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(search),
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

// Espelha o exemplo `admin-tentativas` de `GET /v1/admin/attempts` em backend/contracts/api.openapi.yaml.
const PAGINA: Schemas['AdminAttemptPage'] = {
  page: 1,
  pageSize: 20,
  total: 128,
  items: [
    {
      id: '7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f',
      user: { id: '0f1e2d3c-4b5a-4968-8776-655443322110', name: 'Ana Ribeiro', email: 'ana@example.com' },
      track: 'AI_ENGINEER',
      status: 'APPROVED',
      finalScore: 83,
      signalCount: 3,
      updatedAt: '2026-12-12T15:44:00Z',
    },
    {
      id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      user: { id: '1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b', name: 'Bruno Lima', email: 'bruno@example.com' },
      track: 'FULL_STACK',
      status: 'CHALLENGE',
      finalScore: null,
      signalCount: 0,
      updatedAt: '2026-12-12T15:30:00Z',
    },
  ],
};

async function renderAdmin() {
  render(
    <NextIntlClientProvider locale="pt" messages={await getMessages('pt')}>
      <AdminPage />
    </NextIntlClientProvider>,
  );
}

function requestUrl(index = 0) {
  return new URL((fetchMock.mock.calls[index]?.[0] as Request).url);
}

describe('lista de tentativas do admin', () => {
  beforeEach(() => {
    search = '';
    meRole = 'ADMIN';
    vi.stubGlobal('fetch', fetchWithMe);
  });

  afterEach(() => {
    fetchMock.mockReset();
    push.mockReset();
    vi.unstubAllGlobals();
  });

  it('ADM-05 quem não é admin não vê a moldura admin nem chama a API de admin', async () => {
    meRole = 'USER';
    await renderAdmin();

    expect(await screen.findByText('Esta área é só para administradores.')).toBeInTheDocument();
    expect(screen.queryByText('Admin', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navegação do admin' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/dashboard');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('enquanto o /me carrega não mostra a moldura admin', async () => {
    await renderAdmin();

    expect(screen.queryByRole('navigation', { name: 'Navegação do admin' })).not.toBeInTheDocument();
    fetchMock.mockResolvedValue(Response.json(PAGINA));
    expect(await screen.findByRole('navigation', { name: 'Navegação do admin' })).toBeInTheDocument();
  });

  it('ADM-01 lista as tentativas com nota e sinais, e leva ao detalhe', async () => {
    fetchMock.mockResolvedValue(Response.json(PAGINA));
    await renderAdmin();

    const ana = await screen.findByRole('link', { name: 'Ana Ribeiro' });
    expect(ana).toHaveAttribute('href', '/admin/attempts/7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f');
    expect(screen.getByText('3 sinais')).toBeInTheDocument();
    expect(screen.getByText('83')).toBeInTheDocument();
    expect(screen.getByText('128 tentativas · 2 nesta página')).toBeInTheDocument();
    expect(requestUrl().pathname).toBe('/api/v1/admin/attempts');
  });

  it('a tabela tem legenda e cabeçalhos de coluna para leitores de tela', async () => {
    fetchMock.mockResolvedValue(Response.json(PAGINA));
    await renderAdmin();

    const table = await screen.findByRole('table', { name: /Tentativas de certificação/ });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers).toHaveLength(6);
    for (const header of headers) {
      expect(header).toHaveAttribute('scope', 'col');
    }
  });

  it('sem filtros não manda track, status nem hasSignals', async () => {
    fetchMock.mockResolvedValue(Response.json(PAGINA));
    await renderAdmin();
    await screen.findByText('Ana Ribeiro');

    const { searchParams } = requestUrl();
    expect(searchParams.has('track')).toBe(false);
    expect(searchParams.has('status')).toBe(false);
    expect(searchParams.has('hasSignals')).toBe(false);
  });

  it('os filtros da URL viram parâmetros da API, repetindo track e status', async () => {
    search = 'track=AI_ENGINEER&track=FULL_STACK&status=PAUSED&hasSignals=true&page=2';
    fetchMock.mockResolvedValue(Response.json({ ...PAGINA, page: 2 }));
    await renderAdmin();
    await screen.findByText('Ana Ribeiro');

    const { searchParams } = requestUrl();
    expect(searchParams.getAll('track')).toEqual(['AI_ENGINEER', 'FULL_STACK']);
    expect(searchParams.getAll('status')).toEqual(['PAUSED']);
    expect(searchParams.get('hasSignals')).toBe('true');
    expect(searchParams.get('page')).toBe('2');
  });

  it('valores inválidos na URL são descartados', async () => {
    search = 'track=HACKER&status=NOPE&page=-3';
    fetchMock.mockResolvedValue(Response.json(PAGINA));
    await renderAdmin();
    await screen.findByText('Ana Ribeiro');

    const { searchParams } = requestUrl();
    expect(searchParams.has('track')).toBe(false);
    expect(searchParams.has('status')).toBe(false);
    expect(searchParams.get('page')).toBe('1');
  });

  it('clicar num filtro grava na URL e volta à primeira página', async () => {
    search = 'status=PAUSED&page=3';
    fetchMock.mockResolvedValue(Response.json(PAGINA));
    await renderAdmin();
    await screen.findByText('Ana Ribeiro');

    fireEvent.click(screen.getByRole('button', { name: 'AI Engineer' }));
    expect(push).toHaveBeenCalledWith('/admin?track=AI_ENGINEER&status=PAUSED');

    fireEvent.click(screen.getByRole('button', { name: 'Pausada' }));
    expect(push).toHaveBeenLastCalledWith('/admin');
  });

  it('pagina com Anterior e Próxima', async () => {
    search = 'page=2';
    fetchMock.mockResolvedValue(Response.json({ ...PAGINA, page: 2 }));
    await renderAdmin();
    await screen.findByText('Ana Ribeiro');

    expect(screen.getByText('Página 2 de 7')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(push).toHaveBeenCalledWith('/admin?page=3');
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(push).toHaveBeenLastCalledWith('/admin');
  });

  it('ADM-05 um 403 mostra que a área é só de admin', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { type: 'about:blank', title: 'Forbidden', status: 403, code: 'FORBIDDEN' },
        { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    await renderAdmin();

    expect(await screen.findByText('Esta área é só para administradores.')).toBeInTheDocument();
  });

  it('erro de carga oferece tentar de novo', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(Response.json(PAGINA));
    await renderAdmin();

    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.getByText('Ana Ribeiro')).toBeInTheDocument());
  });

  it('lista vazia mostra a mensagem', async () => {
    fetchMock.mockResolvedValue(Response.json({ ...PAGINA, total: 0, items: [] }));
    await renderAdmin();

    expect(await screen.findByText('Nenhuma tentativa com esses filtros.')).toBeInTheDocument();
  });
});
