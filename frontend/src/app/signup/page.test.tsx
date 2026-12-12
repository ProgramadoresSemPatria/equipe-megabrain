import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Locale } from '@/i18n/locale';
import SignupPage from './page';
import { toast } from 'sonner';

const push = vi.fn();
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const fetchMock = vi.fn<typeof fetch>();

/** O cadastro responde 201 sem corpo e sem cookies: não abre sessão (AUTH-01). */
function created() {
  return new Response(null, { status: 201, headers: { 'Content-Length': '0' } });
}

function problem(status: number, code: string, details?: Record<string, unknown>) {
  return Response.json(
    { type: 'about:blank', title: code, status, code, ...(details ? { details } : {}) },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

async function renderSignup(options: { next?: string; locale?: Locale } = {}) {
  const locale = options.locale ?? 'pt';
  const page = await SignupPage({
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
  fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
}

function fillAndSubmit(password = 'correct-horse-9') {
  fill('Nome', 'Ana Ribeiro');
  fill('E-mail', 'ana@example.com');
  fill('Senha', password);
  submitForm();
}

async function expectToast(text: string) {
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(text), expect.anything()),
  );
}

describe('tela de cadastro', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.mocked(toast.error).mockClear();
    fetchMock.mockReset();
    push.mockReset();
    vi.unstubAllGlobals();
  });

  it('AUTH-01 o formulário usa POST, para a senha nunca ir na URL se o JavaScript não carregar', async () => {
    await renderSignup();
    expect(screen.getByLabelText('E-mail').closest('form')).toHaveAttribute('method', 'post');
  });

  it('AUTH-01 envia nome, e-mail e senha e leva ao login depois de criar a conta, com aviso de sucesso', async () => {
    fetchMock.mockResolvedValue(created());
    await renderSignup();

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?next=%2Fdashboard'));
    expect(toast.success).toHaveBeenCalledWith(
      'Conta criada.',
      expect.objectContaining({ description: 'Entre com o seu e-mail e a sua senha.' }),
    );
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/v1/auth/signup');
    expect(await request.json()).toEqual({
      name: 'Ana Ribeiro',
      email: 'ana@example.com',
      password: 'correct-horse-9',
    });
  });

  it('AUTH-01 depois do cadastro o login recebe o next quando ele é interno', async () => {
    fetchMock.mockResolvedValue(created());
    await renderSignup({ next: '/dashboard/teoria' });

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fteoria'));
  });

  it('AUTH-01 um next de outro site é ignorado e o login recebe o dashboard', async () => {
    fetchMock.mockResolvedValue(created());
    await renderSignup({ next: 'https://evil.example/x' });

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?next=%2Fdashboard'));
  });

  it('AUTH-02 e-mail já cadastrado mostra "E-mail já cadastrado" no formulário', async () => {
    fetchMock.mockResolvedValue(problem(409, 'EMAIL_TAKEN'));
    await renderSignup();

    fillAndSubmit();

    await expectToast('E-mail já cadastrado.');
    expect(screen.queryByText(/já cadastrado/i)).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('AUTH-03 senha curta mostra o mínimo da API no campo senha', async () => {
    fetchMock.mockResolvedValue(problem(400, 'PASSWORD_TOO_SHORT', { minLength: 8 }));
    await renderSignup();

    fillAndSubmit('curta');

    const password = screen.getByLabelText('Senha');
    await waitFor(() => expect(password).toHaveAttribute('aria-invalid', 'true'));
    expect(
      screen.getByText('A senha precisa ter no mínimo 8 caracteres.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid', 'true');
    expect(push).not.toHaveBeenCalled();
  });

  it('AUTH-03 usa o mínimo que a API devolve, não um valor fixo', async () => {
    fetchMock.mockResolvedValue(problem(400, 'PASSWORD_TOO_SHORT', { minLength: 12 }));
    await renderSignup();

    fillAndSubmit('curta');

    expect(
      await screen.findByText('A senha precisa ter no mínimo 12 caracteres.'),
    ).toBeInTheDocument();
  });

  it('AUTH-01 dados inválidos mostram uma mensagem no campo que a API apontou', async () => {
    fetchMock.mockResolvedValue(
      problem(400, 'VALIDATION_FAILED', { fields: [{ field: 'email', code: 'INVALID_EMAIL' }] }),
    );
    await renderSignup();

    fillAndSubmit();

    expect(await screen.findByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('AUTH-01 formulário vazio mostra o erro de todos os campos de uma vez, sem chamar a API', async () => {
    await renderSignup();

    submitForm();

    expect(await screen.findByText('Informe o seu nome.')).toBeInTheDocument();
    expect(screen.getByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(screen.getByText('Informe a sua senha.')).toBeInTheDocument();
    for (const label of ['Nome', 'E-mail', 'Senha']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('AUTH-01 só os campos vazios são apontados, e o envio acontece depois de preencher', async () => {
    fetchMock.mockResolvedValue(created());
    await renderSignup();

    fill('Nome', 'Ana Ribeiro');
    submitForm();

    expect(await screen.findByText('Informe um e-mail válido.')).toBeInTheDocument();
    expect(screen.getByText('Informe a sua senha.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).not.toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();

    fill('E-mail', 'ana@example.com');
    fill('Senha', 'correct-horse-9');
    submitForm();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?next=%2Fdashboard'));
    expect(screen.queryByText('Informe a sua senha.')).not.toBeInTheDocument();
  });

  it('AUTH-01 nome só com espaços conta como vazio', async () => {
    await renderSignup();

    fill('Nome', '   ');
    fill('E-mail', 'ana@example.com');
    fill('Senha', 'correct-horse-9');
    submitForm();

    expect(await screen.findByText('Informe o seu nome.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('AUTH-01 erro inesperado e falha de rede mostram a mensagem genérica', async () => {
    fetchMock.mockResolvedValueOnce(problem(500, 'SERVICE_UNAVAILABLE'));
    await renderSignup();

    fillAndSubmit();
    await expectToast('Não foi possível criar a conta.');
    expect(toast.error).toHaveBeenCalledWith(
      'Não foi possível criar a conta.',
      expect.objectContaining({ description: 'Tente novamente.' }),
    );

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.mocked(toast.error).mockClear();
    submitForm();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await expectToast('Não foi possível criar a conta.');
    expect(push).not.toHaveBeenCalled();
  });

  it('AUTH-01 o botão fica desabilitado durante o envio, para não criar a conta duas vezes', async () => {
    let finish: (response: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));
    await renderSignup();

    fillAndSubmit();

    const button = await screen.findByRole('button', { name: 'Criando conta…' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    finish(created());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?next=%2Fdashboard'));
  });

  it('AUTH-01 a tela traz o cabeçalho com o link para entrar e o painel "Antes de começar"', async () => {
    await renderSignup();

    expect(screen.getByRole('heading', { name: 'Crie sua conta' })).toBeInTheDocument();
    const login = screen.getAllByRole('link', { name: 'Entrar' });
    expect(login.length).toBeGreaterThanOrEqual(1);
    for (const link of login) {
      expect(link).toHaveAttribute('href', '/login');
    }
    expect(screen.getByText('Antes de começar')).toBeInTheDocument();
    expect(screen.getByText('Seu nome vai no certificado.')).toBeInTheDocument();
    expect(screen.getByText('Uma trilha por pessoa.')).toBeInTheDocument();
    expect(screen.getByText('Mínimo de 8 caracteres')).toBeInTheDocument();
  });

  it('AUTH-01 em inglês a tela e a mensagem do e-mail já cadastrado saem em inglês', async () => {
    fetchMock.mockResolvedValue(problem(409, 'EMAIL_TAKEN'));
    await renderSignup({ locale: 'en' });

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-horse-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await expectToast('Email already registered.');
  });
});
