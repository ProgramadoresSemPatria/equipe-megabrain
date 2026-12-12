import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import TheoryPage from './page';

const replace = vi.fn();
// O `useRouter` do Next devolve sempre o mesmo objeto; o mock também, ou a carga reinicia a cada render.
const router = { push: vi.fn(), replace };
vi.mock('next/navigation', () => ({
  usePathname: () => '/attempt/theory',
  useRouter: () => router,
}));

const fetchMock = vi.fn<typeof fetch>();

type TheoryState = Schemas['TheoryState'];

// Espelham os exemplos de `GET /v1/attempts/current/theory` em backend/contracts/api.openapi.yaml.
const BASE: TheoryState = {
  status: 'IN_PROGRESS',
  tryNumber: 1,
  maxTries: 2,
  totalQuestions: 15,
  answeredCount: 6,
  current: {
    index: 7,
    prompt: 'Qual mudança ataca a causa do problema?',
    options: [
      { id: 'o1', text: 'Aumentar a temperatura do modelo' },
      { id: 'o2', text: 'Exigir citação de um trecho recuperado' },
      { id: 'o3', text: 'Trocar o modelo de embeddings' },
    ],
    deadlineAt: '2026-12-12T14:05:00Z',
  },
  lastExpiredIndex: null,
  result: null,
  serverTime: '2026-12-12T14:02:46Z',
};
const EXPIRADA: TheoryState = {
  ...BASE,
  answeredCount: 7,
  current: { ...BASE.current!, index: 8 },
  lastExpiredIndex: 7,
};
const REFAZER: TheoryState = {
  ...BASE,
  status: 'RETRY_AVAILABLE',
  answeredCount: 15,
  current: null,
  result: { score: 53, correctCount: 8, total: 15, passed: false, outcome: 'RETRY_AVAILABLE', cooldownUntil: null },
};
const APROVADA: TheoryState = {
  ...REFAZER,
  status: 'PASSED',
  result: { score: 87, correctCount: 13, total: 15, passed: true, outcome: 'ADVANCED', cooldownUntil: null },
};
const REPROVADA: TheoryState = {
  ...REFAZER,
  status: 'FAILED',
  tryNumber: 2,
  result: {
    score: 47,
    correctCount: 7,
    total: 15,
    passed: false,
    outcome: 'ATTEMPT_FAILED',
    cooldownUntil: '2026-12-15T14:40:00Z',
  },
};
const NAO_INICIADA: TheoryState = { ...BASE, status: 'NOT_STARTED', tryNumber: 0, answeredCount: 0, current: null };

function problem(status: number, code: string) {
  return Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

async function renderTheory() {
  render(
    <NextIntlClientProvider locale="pt" messages={await getMessages('pt')}>
      <TheoryPage />
    </NextIntlClientProvider>,
  );
}

function requestAt(index: number) {
  return fetchMock.mock.calls[index]?.[0] as Request;
}

describe('tela da teoria', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    replace.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('mostra a questão com o tempo restante vindo da API, sem botão de voltar', async () => {
    fetchMock.mockResolvedValue(Response.json(BASE));
    await renderTheory();

    expect(await screen.findByRole('heading', { name: 'Questão 7 de 15' })).toBeInTheDocument();
    // deadlineAt - serverTime = 2:14, qualquer que seja o relógio do navegador.
    expect(screen.getByRole('timer')).toHaveTextContent('02:14');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /voltar|anterior/i })).not.toBeInTheDocument();
    expect(screen.getByText('6 respondidas · 9 restantes', { exact: false })).toBeInTheDocument();
  });

  it('em StrictMode a carga e o início da teoria saem uma vez só', async () => {
    fetchMock.mockImplementation(async (input) => {
      const request = input as Request;
      return Response.json(request.method === 'POST' ? BASE : NAO_INICIADA);
    });
    render(
      <StrictMode>
        <NextIntlClientProvider locale="pt" messages={await getMessages('pt')}>
          <TheoryPage />
        </NextIntlClientProvider>
      </StrictMode>,
    );

    expect(await screen.findByRole('heading', { name: 'Questão 7 de 15' })).toBeInTheDocument();
    const calls = fetchMock.mock.calls.map(([input]) => {
      const request = input as Request;
      return `${request.method} ${new URL(request.url).pathname}`;
    });
    expect(calls).toEqual([
      'GET /api/v1/attempts/current/theory',
      'POST /api/v1/attempts/current/theory/start',
    ]);
  });

  it('confirmar envia a questão e a alternativa e mostra a próxima', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(BASE))
      .mockResolvedValueOnce(Response.json(EXPIRADA, { status: 200 }));
    await renderTheory();

    const confirm = await screen.findByRole('button', { name: 'Confirmar resposta' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Exigir citação/ }));
    fireEvent.click(confirm);

    expect(await screen.findByRole('heading', { name: 'Questão 8 de 15' })).toBeInTheDocument();
    const request = requestAt(1);
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/v1/attempts/current/theory/answer');
    expect(await request.json()).toEqual({ questionIndex: 7, optionId: 'o2' });
  });

  it('questão expirada mostra o aviso e marca a questão no painel', async () => {
    fetchMock.mockResolvedValue(Response.json(EXPIRADA));
    await renderTheory();

    expect(
      await screen.findByText('O tempo da questão 7 acabou. Ela foi registrada como errada.'),
    ).toBeInTheDocument();
    expect(screen.getByTitle('Expirada')).toHaveTextContent('7');
  });

  it('o painel não marca como respondida uma questão anterior de estado desconhecido', async () => {
    fetchMock.mockResolvedValue(Response.json(EXPIRADA));
    await renderTheory();

    await screen.findByRole('heading', { name: 'Questão 8 de 15' });
    expect(screen.queryByTitle('Respondida')).not.toBeInTheDocument();
    expect(screen.getAllByTitle('Encerrada').map((item) => item.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(screen.getByTitle('Atual')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTitle('Atual')).toHaveTextContent('8');
    expect(screen.getAllByTitle('Pendente')).toHaveLength(7);
  });

  it('com duas expirações, só a última informada vira expirada e a anterior não é dada como respondida', async () => {
    const primeira: TheoryState = {
      ...BASE,
      answeredCount: 3,
      current: { ...BASE.current!, index: 4 },
      lastExpiredIndex: 3,
    };
    const segunda: TheoryState = {
      ...BASE,
      answeredCount: 5,
      current: { ...BASE.current!, index: 6 },
      lastExpiredIndex: 5,
    };
    fetchMock.mockResolvedValueOnce(Response.json(primeira)).mockResolvedValueOnce(Response.json(segunda));
    await renderTheory();

    await screen.findByRole('heading', { name: 'Questão 4 de 15' });
    expect(screen.getByTitle('Expirada')).toHaveTextContent('3');

    fireEvent.click(screen.getByRole('radio', { name: /Exigir citação/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar resposta' }));

    await screen.findByRole('heading', { name: 'Questão 6 de 15' });
    // A 3 deixa de ser conhecida como expirada: a API só informa a última.
    expect(screen.getByTitle('Expirada')).toHaveTextContent('5');
    expect(screen.queryByTitle('Respondida')).not.toBeInTheDocument();
    expect(screen.getAllByTitle('Encerrada').map((item) => item.textContent)).toEqual(['1', '2', '3', '4']);
    expect(screen.getByTitle('Atual')).toHaveTextContent('6');
  });

  it('QUESTION_INDEX_MISMATCH recarrega o estado em vez de mostrar erro', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(BASE))
      .mockResolvedValueOnce(problem(409, 'QUESTION_INDEX_MISMATCH'))
      .mockResolvedValueOnce(Response.json(EXPIRADA));
    await renderTheory();

    fireEvent.click(await screen.findByRole('radio', { name: /Exigir citação/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar resposta' }));

    expect(await screen.findByRole('heading', { name: 'Questão 8 de 15' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(requestAt(2).method).toBe('GET');
  });

  it('quando o tempo zera, pede o estado de novo ao servidor', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-12T14:02:46Z'));
    fetchMock
      .mockResolvedValueOnce(Response.json({ ...BASE, serverTime: '2026-12-12T14:04:59Z' }))
      .mockResolvedValueOnce(Response.json(EXPIRADA));
    await renderTheory();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('00:01');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('00:00');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // O pedido sai um instante depois de zerar, para o servidor já ter vencido a questão.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { name: 'Questão 8 de 15' })).toBeInTheDocument();
  });

  it('teoria não iniciada é iniciada pela tela', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(NAO_INICIADA))
      .mockResolvedValueOnce(Response.json(BASE));
    await renderTheory();

    expect(await screen.findByRole('heading', { name: 'Questão 7 de 15' })).toBeInTheDocument();
    expect(requestAt(1).method).toBe('POST');
    expect(new URL(requestAt(1).url).pathname).toBe('/api/v1/attempts/current/theory/start');
  });

  it('abaixo do mínimo com uma tentativa sobrando permite refazer', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(REFAZER))
      .mockResolvedValueOnce(Response.json({ ...BASE, tryNumber: 2 }));
    await renderTheory();

    expect(await screen.findByText('Você fez 53 na teoria. O mínimo é 60.')).toBeInTheDocument();
    expect(screen.getByText('8 de 15')).toBeInTheDocument();
    expect(screen.getByText('1 de 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Refazer a teoria/ }));

    expect(await screen.findByRole('heading', { name: 'Questão 7 de 15' })).toBeInTheDocument();
    expect(new URL(requestAt(1).url).pathname).toBe('/api/v1/attempts/current/theory/start');
  });

  it('aprovada mostra as questões corretas e o caminho para o code challenge', async () => {
    fetchMock.mockResolvedValue(Response.json(APROVADA));
    await renderTheory();

    expect(await screen.findByText('13 de 15 questões corretas.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ir para o code challenge/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Refazer/ })).not.toBeInTheDocument();
  });

  it('reprovada de vez não oferece refazer e mostra quando pode recomeçar', async () => {
    fetchMock.mockResolvedValue(Response.json(REPROVADA));
    await renderTheory();

    expect(await screen.findByText(/Esta foi a última tentativa da etapa/)).toHaveTextContent(
      /a partir de 15 de dezembro de 2026/,
    );
    expect(screen.queryByRole('button', { name: /Refazer/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toBeInTheDocument();
  });

  it('sem tentativa ativa leva ao dashboard', async () => {
    fetchMock.mockResolvedValue(problem(404, 'NO_ACTIVE_ATTEMPT'));
    await renderTheory();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('falha ao carregar mostra o erro e permite tentar de novo', async () => {
    fetchMock.mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(Response.json(BASE));
    await renderTheory();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar a teoria.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('heading', { name: 'Questão 7 de 15' })).toBeInTheDocument();
  });

  it('trilha sem questões (503 no início) mostra o aviso próprio, volta ao painel e ainda permite tentar de novo', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(NAO_INICIADA))
      .mockResolvedValueOnce(problem(503, 'SERVICE_UNAVAILABLE'))
      .mockResolvedValueOnce(Response.json(BASE));
    await renderTheory();

    expect(await screen.findByRole('alert')).toHaveTextContent('Esta trilha ainda não tem questões disponíveis. Tente mais tarde.');
    expect(screen.queryByText('Não foi possível carregar a teoria.')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/dashboard');

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { name: 'Questão 7 de 15' })).toBeInTheDocument();
  });

  it('erro 500 no início continua sendo a falha genérica', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(NAO_INICIADA)).mockResolvedValueOnce(problem(500, 'SERVICE_UNAVAILABLE'));
    await renderTheory();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar a teoria.');
    expect(screen.queryByRole('link', { name: 'Voltar ao painel' })).not.toBeInTheDocument();
  });

  it('copiar a questão é impedido e vira sinal de integridade', async () => {
    fetchMock.mockResolvedValue(Response.json(BASE)).mockResolvedValueOnce(Response.json(BASE));
    await renderTheory();

    const prompt = await screen.findByText(BASE.current!.prompt);
    expect(fireEvent.copy(prompt)).toBe(false);
    expect(fireEvent.contextMenu(prompt)).toBe(false);

    await waitFor(() => {
      const signal = fetchMock.mock.calls.map(([input]) => input as Request).find((r) => r.method === 'POST');
      expect(signal && new URL(signal.url).pathname).toBe('/api/v1/attempts/current/signals');
    });
  });
});
