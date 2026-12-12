import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Locale } from '@/i18n/locale';
import LoginPage from './page';
import { toast } from 'sonner';

// O horário de liberação sai no fuso do navegador; o teste fixa o fuso.
process.env.TZ = 'UTC';

const push = vi.fn();
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const fetchMock = vi.fn<typeof fetch>();

const ME = { id: 'u1', name: 'Ana Ribeiro', email: 'ana@example.com', role: 'CANDIDATE' };

function problem(status: number, code: string, details?: Record<string, unknown>) {
  return Response.json(
    { type: 'about:blank', title: code, status, code, ...(details ? { details } : {}) },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

async function renderLogin(options: { next?: string; locale?: Locale } = {}) {
  const locale = options.locale ?? 'pt';
  const page = await LoginPage({
    searchParams: Promise.resolve(options.next === undefined ? {} : { next: options.next }),
  });
  render(
    <NextIntlClientProvider locale={locale} messages={await getMessages(locale)}>
      {page}
    </NextIntlClientProvider>,
  );
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function submitForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

function fillAndSubmit(password = 'correct-horse-9') {
  fill('E-mail', 'ana@example.com');
  fill('Senha', password);
  submitForm();
}

async function expectToast(text: string) {
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(text), expect.anything()),
  );
}

describe('tela de login', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.mocked(toast.error).mockClear();
    fetchMock.mockReset();
    push.mockReset();
    vi.unstubAllGlobals();
  });

  it('AUTH-05 o formulário usa POST, para a senha nunca ir na URL se o JavaScript não carregar', async () => {
    await renderLogin();
    expect(screen.getByLabelText('E-mail').closest('form')).toHaveAttribute('method', 'post');
  });

  it('AUTH-05 envia e-mail e senha e leva ao dashboard depois de entrar', async () => {
    fetchMock.mockResolvedValue(Response.json(ME));
    await renderLogin();

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard'));
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/v1/auth/login');
    expect(await request.json()).toEqual({ email: 'ana@example.com', password: 'correct-horse-9' });
  });

  it('AUTH-05 depois de entrar volta para a tela de next quando ela é interna', async () => {
    fetchMock.mockResolvedValue(Response.json(ME));
    await renderLogin({ next: '/dashboard/teoria' });

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard/teoria'));
  });

  it('AUTH-05 um next de outro site é ignorado e leva ao dashboard', async () => {
    fetchMock.mockResolvedValue(Response.json(ME));
    await renderLogin({ next: '//evil.example/x' });

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard'));
  });

  it.each([
    // Valores que o callback do OAuth manda quando a sessão caiu no meio (GH-03); chegam já decodificados.
    ['/dashboard?github=error&code=GITHUB_OAUTH_FAILED'],
    ['/tracks?github=error&code=GITHUB_OAUTH_FAILED'],
    ['/attempt/challenge?github=error&code=GITHUB_OAUTH_FAILED'],
  ])('GH-03 depois de entrar volta para %s, com a query do retorno do OAuth', async (next) => {
    fetchMock.mockResolvedValue(Response.json(ME));
    await renderLogin({ next });

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith(next));
  });

  it.each([
    ['https://evil.example/dashboard?github=error&code=GITHUB_OAUTH_FAILED'],
    ['//evil.example/dashboard?github=error&code=GITHUB_OAUTH_FAILED'],
    ['///evil.example?github=error'],
    ['/\\evil.example/dashboard?github=error'],
    ['/dashboard?github=error&code=X\\evil'],
    ['\\\\evil.example\\dashboard?github=error'],
    ['/\t/evil.example?github=error'],
    ['/.//evil.example?github=error'],
    ['javascript:alert(1)//?github=error'],
    ['dashboard?github=error&code=GITHUB_OAUTH_FAILED'],
    ['?github=error&code=GITHUB_OAUTH_FAILED'],
  ])('GH-03 um next malicioso com query (%j) não vira redirect aberto e leva ao dashboard', async (next) => {
    fetchMock.mockResolvedValue(Response.json(ME));
    await renderLogin({ next });

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard'));
  });

  it('AUTH-05 credenciais erradas mostram "E-mail ou senha incorretos" e não saem da tela', async () => {
    fetchMock.mockResolvedValue(problem(401, 'INVALID_CREDENTIALS'));
    await renderLogin();

    fillAndSubmit('errada-123');

    await expectToast('E-mail ou senha incorretos');
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('AUTH-06 o bloqueio mostra o horário de liberação e desabilita o botão', async () => {
    fetchMock.mockResolvedValue(
      problem(423, 'LOGIN_LOCKED', { lockedUntil: '2026-12-12T15:12:00Z' }),
    );
    await renderLogin();

    fillAndSubmit('errada-123');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Login bloqueado por 15 minutos');
    expect(alert).toHaveTextContent('Tente de novo às 15:12');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled();
    expect(screen.getByLabelText('E-mail')).toHaveValue('ana@example.com');
    expect(push).not.toHaveBeenCalled();
  });

  it('AUTH-06 o botão reabilita sozinho quando o horário de liberação passa', async () => {
    const lockedUntil = new Date(Date.now() + 700).toISOString();
    fetchMock.mockResolvedValue(problem(423, 'LOGIN_LOCKED', { lockedUntil }));
    await renderLogin();

    fillAndSubmit('errada-123');
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled(), {
      timeout: 3000,
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('AUTH-06 sem horário válido na resposta o bloqueio cai na mensagem genérica', async () => {
    fetchMock.mockResolvedValue(problem(423, 'LOGIN_LOCKED'));
    await renderLogin();

    fillAndSubmit('errada-123');

    await expectToast('Não foi possível entrar');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('AUTH-05 campos vazios seguem para a API e dados inválidos mostram a mensagem de campos', async () => {
    fetchMock.mockResolvedValue(problem(400, 'VALIDATION_FAILED'));
    await renderLogin();

    submitForm();

    await expectToast('Informe o e-mail e a senha.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('AUTH-05 erro inesperado e falha de rede mostram a mensagem genérica', async () => {
    fetchMock.mockResolvedValueOnce(problem(500, 'INTERNAL'));
    await renderLogin();

    fillAndSubmit();
    await expectToast('Não foi possível entrar');

    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    vi.mocked(toast.error).mockClear();
    submitForm();
    await expectToast('Não foi possível entrar');
  });

  it('AUTH-05 o botão fica desabilitado durante o envio, para não enviar duas vezes', async () => {
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));
    await renderLogin();

    fillAndSubmit();

    expect(await screen.findByRole('button', { name: 'Entrando…' })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form') as HTMLFormElement);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(Response.json(ME));
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it('AUTH-05 a tela traz o cabeçalho e o link para criar conta', async () => {
    await renderLogin();

    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Criar conta' })).toHaveLength(2);
    for (const link of screen.getAllByRole('link', { name: 'Criar conta' })) {
      expect(link).toHaveAttribute('href', '/signup');
    }
  });

  it('AUTH-06 em inglês o bloqueio sai em inglês', async () => {
    fetchMock.mockResolvedValue(
      problem(423, 'LOGIN_LOCKED', { lockedUntil: '2026-12-12T15:12:00Z' }),
    );
    await renderLogin({ locale: 'en' });

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Login blocked for 15 minutes');
    expect(alert).toHaveTextContent('Try again at 03:12 PM');
  });
});
