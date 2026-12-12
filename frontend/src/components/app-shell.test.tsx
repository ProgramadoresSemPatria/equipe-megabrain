import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import { toast } from 'sonner';
import { AppShell } from './app-shell';

const push = vi.fn();
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ push }),
}));

async function renderShell() {
  render(
    <NextIntlClientProvider locale="pt" timeZone="America/Sao_Paulo" messages={await getMessages('pt')}>
      <AppShell>
        <p>Conteúdo da tela</p>
      </AppShell>
    </NextIntlClientProvider>,
  );
  const openButton = screen.getByRole('button', { name: 'Abrir menu' });
  const menu = document.getElementById(openButton.getAttribute('aria-controls') ?? '');
  if (!menu) {
    throw new Error('o botão do menu não aponta para o menu');
  }
  return { openButton, menu };
}

describe('AppShell no celular', () => {
  it('começa com o menu fechado e o conteúdo visível', async () => {
    const { openButton, menu } = await renderShell();

    expect(openButton).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveAttribute('data-state', 'closed');
    expect(screen.getByText('Conteúdo da tela')).toBeInTheDocument();
  });

  it('no topo, a logo vem antes do botão de menu (logo à esquerda, menu à direita)', async () => {
    const { openButton } = await renderShell();
    const header = openButton.closest('header');
    const logoLink = header?.querySelector('a[href="/dashboard"]');

    expect(logoLink).not.toBeNull();
    expect(logoLink?.compareDocumentPosition(openButton)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('abre o menu pelo botão do topo e põe o foco no botão de fechar', async () => {
    const { openButton, menu } = await renderShell();

    fireEvent.click(openButton);

    expect(openButton).toHaveAttribute('aria-expanded', 'true');
    expect(menu).toHaveAttribute('data-state', 'open');
    expect(screen.getByRole('button', { name: 'Fechar menu' })).toHaveFocus();
  });

  it('fecha com Esc e devolve o foco ao botão do topo', async () => {
    const { openButton, menu } = await renderShell();
    fireEvent.click(openButton);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(menu).toHaveAttribute('data-state', 'closed');
    expect(openButton).toHaveFocus();
  });

  it('fecha pelo botão de fechar', async () => {
    const { openButton, menu } = await renderShell();
    fireEvent.click(openButton);

    fireEvent.click(screen.getByRole('button', { name: 'Fechar menu' }));

    expect(menu).toHaveAttribute('data-state', 'closed');
    expect(openButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('fecha ao escolher um destino no menu', async () => {
    const { openButton, menu } = await renderShell();
    fireEvent.click(openButton);
    // O jsdom não navega entre documentos; o teste só observa a gaveta.
    const link = screen.getByRole('link', { name: 'Meus certificados' });
    link.addEventListener('click', (event) => event.preventDefault());

    fireEvent.click(link);

    expect(menu).toHaveAttribute('data-state', 'closed');
  });

  it('marca a tela atual no menu', async () => {
    await renderShell();

    expect(screen.getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('AppShell, botão Sair', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.mocked(toast.error).mockClear();
    fetchMock.mockReset();
    push.mockReset();
    vi.unstubAllGlobals();
  });

  it('fica no rodapé do menu lateral', async () => {
    const { menu } = await renderShell();

    expect(menu).toContainElement(screen.getByRole('button', { name: 'Sair' }));
  });

  it('AUTH-07 encerra a sessão na API e leva ao login', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/v1/auth/logout');
  });

  it('AUTH-07 se a API falhar, continua logado e mostra o erro', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    await renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sair' })).toBeEnabled();
  });
});

describe('AppShell, link de salto', () => {
  it('é o primeiro elemento focável (primeiro Tab) e ativá-lo move o foco para o conteúdo principal', async () => {
    await renderShell();
    // O jsdom não move o foco com Tab: o primeiro Tab cai no primeiro focável na ordem do documento.
    const firstTabStop = document.querySelector<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]');
    const skip = screen.getByRole('link', { name: 'Pular para o conteúdo' });
    expect(firstTabStop).toBe(skip);
    skip.focus();
    expect(skip).toHaveFocus();

    fireEvent.click(skip);

    const main = screen.getByRole('main');
    expect(main).toHaveFocus();
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(main).toContainElement(screen.getByText('Conteúdo da tela'));
  });
});
