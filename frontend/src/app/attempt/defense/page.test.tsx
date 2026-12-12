import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFENSE_POLL_MS } from '@/features/defense/defense';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import DefensePage from './page';
import { toast } from 'sonner';

const replace = vi.fn();
const router = { push: vi.fn(), replace };
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/attempt/defense',
  useRouter: () => router,
}));

type DefenseState = Schemas['DefenseState'];

// Espelham os exemplos de `GET /v1/attempts/current/defense` em backend/contracts/api.openapi.yaml.
const RUBRICA: DefenseState['rubric'] = [
  { id: 'CODE_UNDERSTANDING', label: 'Compreensão do próprio código', weight: 0.25 },
  { id: 'DECISION_JUSTIFICATION', label: 'Justificativa das decisões', weight: 0.25 },
  { id: 'CONCEPT_MASTERY', label: 'Domínio dos conceitos', weight: 0.2 },
  { id: 'PROBLEM_IDENTIFICATION', label: 'Identificar problemas', weight: 0.15 },
  { id: 'IMPROVEMENT_PROPOSALS', label: 'Propor melhorias', weight: 0.15 },
];
const BASE: DefenseState = {
  status: 'AWAITING_START',
  tryNumber: 0,
  maxTries: 2,
  unlockedAt: '2026-12-12T15:35:10Z',
  startDeadlineAt: '2026-12-13T15:35:10Z',
  startedAt: null,
  totalQuestions: 6,
  turns: [],
  current: null,
  generatingQuestion: false,
  rubric: RUBRICA,
  result: null,
  missedStartDeadline: false,
  paused: null,
  serverTime: '2026-12-12T15:35:20Z',
};
const TURNS: DefenseState['turns'] = [
  {
    index: 1,
    question: 'Por que você escolheu chunks de 400 tokens com sobreposição de 50?',
    anchor: { path: 'src/index.py', startLine: 12, endLine: 15 },
    answer: 'Testei 200 e 800 com as perguntas do eval.',
    answeredAt: '2026-12-12T15:37:40Z',
    expired: false,
  },
  {
    index: 2,
    question: 'Por que você separou a validação do schema da geração da resposta?',
    anchor: { path: 'src/answer.py', startLine: 30, endLine: 48 },
    answer: '',
    answeredAt: null,
    expired: true,
  },
];
const LIBERADA = BASE;
const EM_ANDAMENTO: DefenseState = {
  ...BASE,
  status: 'IN_PROGRESS',
  tryNumber: 1,
  startedAt: '2026-12-12T15:36:00Z',
  turns: TURNS,
  current: {
    index: 3,
    question: 'Seu retriever descarta trechos com score abaixo de 0,72. O que acontece com perguntas muito curtas?',
    anchor: { path: 'src/retriever.py', startLine: 40, endLine: 43, snippet: 'return [h for h in hits if h.score >= 0.72]' },
    deadlineAt: '2026-12-12T15:44:12Z',
  },
  serverTime: '2026-12-12T15:41:00Z',
};
const GERANDO: DefenseState = { ...EM_ANDAMENTO, current: null, generatingQuestion: true };
const AVALIANDO: DefenseState = { ...EM_ANDAMENTO, status: 'EVALUATING', current: null };
const APROVADA: DefenseState = {
  ...AVALIANDO,
  status: 'PASSED',
  result: { score: 86, passed: true, outcome: 'ADVANCED' },
};
// 1ª defesa reprovada: a nova janela de 24 h vale a partir da reprovação (DEF-14).
const REFAZER: DefenseState = {
  ...AVALIANDO,
  status: 'RETRY_AVAILABLE',
  startDeadlineAt: '2026-12-14T16:00:00Z',
  result: { score: 48, passed: false, outcome: 'RETRY_AVAILABLE' },
  serverTime: '2026-12-13T16:00:00Z',
};

const fetchMock = vi.fn<typeof fetch>();

function problem(status: number, code: string) {
  return Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

/** Pedidos feitos à API, no formato `MÉTODO /caminho`. */
function calls() {
  return fetchMock.mock.calls.map(([input, init]) => {
    const request = input instanceof Request ? input : new Request(input, init);
    return `${request.method} ${new URL(request.url).pathname.replace(/^\/api/, '')}`;
  });
}

async function renderDefense() {
  render(
    <NextIntlClientProvider locale="pt" timeZone="America/Sao_Paulo" messages={await getMessages('pt')}>
      <DefensePage />
    </NextIntlClientProvider>,
  );
}

describe('tela da defesa', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.mocked(toast.error).mockClear();
    replace.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('mostra o prazo de 24 horas para começar e as regras da defesa (DEF-01, 13-14)', async () => {
    // O tempo por resposta vem de `GET /v1/config` (config.timing), não do código.
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return request.url.endsWith('/v1/config')
        ? Response.json({ demoMode: false, timing: { defenseAnswerSeconds: 240 } })
        : Response.json(LIBERADA);
    });
    await renderDefense();

    expect(await screen.findByRole('heading', { name: 'Defesa técnica' })).toBeInTheDocument();
    // 15:35:20 → 15:35:10 do dia seguinte: faltam 23 h 59 min 50 s.
    expect(screen.getByText('23 h 59 min')).toBeInTheDocument();
    expect(screen.getByText(/6 perguntas sobre o código/)).toBeInTheDocument();
    expect(await screen.findByText(/4 minutos por resposta/)).toBeInTheDocument();
    expect(screen.getByText(/Colar está desativado/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Começar a defesa/ })).toBeEnabled();
  });

  it('começa a defesa pelo botão e passa a mostrar a geração da primeira pergunta (DEF-03)', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return request.method === 'POST'
        ? Response.json({ ...GERANDO, turns: [], tryNumber: 1 }, { status: 202 })
        : Response.json(LIBERADA);
    });
    await renderDefense();

    fireEvent.click(await screen.findByRole('button', { name: /Começar a defesa/ }));

    expect(await screen.findByText(/preparando a próxima pergunta/i)).toBeInTheDocument();
    expect(calls()).toContain('POST /v1/attempts/current/defense/start');
  });

  it('recarregar mostra a conversa até ali e a pergunta atual com o tempo restante (DEF-13, 07)', async () => {
    fetchMock.mockImplementation(async () => Response.json(EM_ANDAMENTO));
    await renderDefense();

    expect(await screen.findByRole('heading', { name: 'Pergunta 3 de 6' })).toBeInTheDocument();
    // As respondidas e a expirada continuam na conversa.
    expect(screen.getByText(TURNS[0]!.question)).toBeInTheDocument();
    expect(screen.getByText(TURNS[0]!.answer)).toBeInTheDocument();
    expect(screen.getByText(TURNS[1]!.question)).toBeInTheDocument();
    expect(screen.getByText(/Tempo esgotado/)).toBeInTheDocument();
    // A pergunta atual, com o arquivo e as linhas do trecho.
    expect(screen.getByText(EM_ANDAMENTO.current!.question)).toBeInTheDocument();
    expect(screen.getByText('src/retriever.py')).toBeInTheDocument();
    expect(screen.getByText(/linhas 40-43/)).toBeInTheDocument();
    expect(screen.getByText('return [h for h in hits if h.score >= 0.72]')).toBeInTheDocument();
    // 15:44:12 − 15:41:00 = 3:12, contado pelo relógio do servidor.
    expect(screen.getByRole('timer')).toHaveTextContent('03:12');
    // A rubrica aparece com os pesos.
    expect(screen.getByText('Compreensão do próprio código')).toBeInTheDocument();
    expect(screen.getAllByText('25%')).toHaveLength(2);
  });

  it('bloqueia colar no campo de resposta e registra a tentativa como sinal (DEF-07)', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return request.method === 'POST' ? Response.json({}, { status: 202 }) : Response.json(EM_ANDAMENTO);
    });
    await renderDefense();

    const field = await screen.findByRole('textbox', { name: 'Sua resposta' });
    const pasted = fireEvent.paste(field, { clipboardData: { getData: () => 'texto copiado' } });

    // `preventDefault` devolve `false`: o texto não entra no campo.
    expect(pasted).toBe(false);
    expect(field).toHaveValue('');
    expect(screen.getByText(/Colar está desativado nesta etapa/)).toBeInTheDocument();
    await waitFor(() => expect(calls()).toContain('POST /v1/attempts/current/signals'));
    const signal = fetchMock.mock.calls.find(([input]) => String(input instanceof Request ? input.url : input).endsWith('/signals'));
    const body = JSON.parse(await (signal![0] as Request).clone().text());
    expect(body).toMatchObject({ kind: 'PASTE_ATTEMPT', stage: 'DEFENSE' });
  });

  it('envia a resposta digitada para a pergunta atual e mostra a próxima (DEF-03, DEF-05)', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.method === 'POST' && request.url.endsWith('/defense/answer')) {
        return Response.json(GERANDO, { status: 202 });
      }
      return Response.json(EM_ANDAMENTO);
    });
    await renderDefense();

    const send = await screen.findByRole('button', { name: 'Enviar resposta' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Sua resposta' }), { target: { value: 'O embedding carrega pouco sinal' } });
    fireEvent.click(send);

    expect(await screen.findByText(/preparando a próxima pergunta/i)).toBeInTheDocument();
    const answer = fetchMock.mock.calls.find(([input]) => String(input instanceof Request ? input.url : input).endsWith('/defense/answer'));
    expect(JSON.parse(await (answer![0] as Request).clone().text())).toEqual({
      turnIndex: 3,
      text: 'O embedding carrega pouco sinal',
    });
  });

  it('impede passar de 20 000 caracteres e mostra o contador', async () => {
    fetchMock.mockImplementation(async () => Response.json(EM_ANDAMENTO));
    await renderDefense();

    const field = await screen.findByRole('textbox', { name: 'Sua resposta' });
    expect(field).toHaveAttribute('maxlength', '20000');
    expect(screen.getByText('0 / 20000')).toBeInTheDocument();
  });

  it('com o tempo zerado, consulta o servidor, que registra a resposta vazia e traz a próxima (DEF-06)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current: DefenseState = {
      ...EM_ANDAMENTO,
      current: { ...EM_ANDAMENTO.current!, deadlineAt: '2026-12-12T15:41:02Z' },
    };
    fetchMock.mockImplementation(async () => Response.json(current));
    await renderDefense();
    expect(await screen.findByRole('timer')).toHaveTextContent('00:02');

    current = {
      ...EM_ANDAMENTO,
      turns: [...TURNS, { ...TURNS[1]!, index: 3, question: 'Pergunta expirada' }],
      current: { ...EM_ANDAMENTO.current!, index: 4, question: 'Como limitar o custo da chamada?' },
    };
    // 2 s até zerar e mais 1 s de espera para o servidor já ter vencido a pergunta.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('00:00');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(await screen.findByText('Como limitar o custo da chamada?')).toBeInTheDocument();
    expect(calls().filter((call) => call === 'GET /v1/attempts/current/defense').length).toBeGreaterThan(1);
    expect(calls()).not.toContain('POST /v1/attempts/current/defense/answer');
  });

  it('recarrega a tela quando a pergunta já não é a atual (TURN_INDEX_MISMATCH)', async () => {
    let current = EM_ANDAMENTO;
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.method === 'POST' && request.url.endsWith('/defense/answer')) {
        current = { ...EM_ANDAMENTO, current: { ...EM_ANDAMENTO.current!, index: 4, question: 'Pergunta nova' } };
        return problem(409, 'TURN_INDEX_MISMATCH');
      }
      return Response.json(current);
    });
    await renderDefense();

    fireEvent.change(await screen.findByRole('textbox', { name: 'Sua resposta' }), { target: { value: 'Tarde demais' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar resposta' }));

    expect(await screen.findByText('Pergunta nova')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('recarrega a tela também quando o servidor recusa a resposta por tempo esgotado (409)', async () => {
    let current = EM_ANDAMENTO;
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.method === 'POST' && request.url.endsWith('/defense/answer')) {
        current = { ...EM_ANDAMENTO, current: { ...EM_ANDAMENTO.current!, index: 4, question: 'Pergunta seguinte' } };
        return problem(409, 'ANSWER_TIME_EXPIRED');
      }
      return Response.json(current);
    });
    await renderDefense();

    fireEvent.change(await screen.findByRole('textbox', { name: 'Sua resposta' }), { target: { value: 'Em cima da hora' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar resposta' }));

    expect(await screen.findByText('Pergunta seguinte')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('mostra "Respostas enviadas" e consulta de novo enquanto avalia (DEF-08, 13-15)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current: DefenseState = AVALIANDO;
    fetchMock.mockImplementation(async () => Response.json(current));
    await renderDefense();

    expect(await screen.findByRole('heading', { name: 'Respostas enviadas' })).toBeInTheDocument();
    expect(screen.getByText(/6 respostas registradas/)).toBeInTheDocument();
    expect(screen.getByText('em andamento')).toBeInTheDocument();

    current = APROVADA;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEFENSE_POLL_MS + 100);
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/attempt/result'));
  });

  it('ATT-10 pausada com uma pergunta aberta mostra a pergunta sem relógio e trava o envio', async () => {
    // Exemplo `defesa-pausada`: `deadlineAt` nulo e o tempo congelado em `paused`.
    const PAUSADA: DefenseState = {
      ...EM_ANDAMENTO,
      current: { ...EM_ANDAMENTO.current!, deadlineAt: null },
      paused: { since: '2026-12-12T15:41:00Z', frozenRemainingSeconds: 180, pausedFrom: 'DEFENSE' },
    };
    fetchMock.mockImplementation(async () => Response.json(PAUSADA));
    await renderDefense();

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(screen.getByText('03:00')).toBeInTheDocument();
    expect(screen.getByText(/Seu retriever descarta trechos/)).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Sua resposta' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enviar resposta' })).toBeDisabled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('ATT-10 a pausa vem no próprio estado da defesa: não consulta /v1/me e segue consultando até a retomada', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const PAUSADA_AVALIANDO: DefenseState = {
      ...AVALIANDO,
      paused: { since: '2026-12-12T15:42:00Z', frozenRemainingSeconds: null, pausedFrom: 'EVALUATING' },
    };
    let current: DefenseState = PAUSADA_AVALIANDO;
    fetchMock.mockImplementation(async () => Response.json(current));
    await renderDefense();

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    // Pausada, ninguém está avaliando.
    expect(screen.queryByText('em andamento')).not.toBeInTheDocument();

    current = AVALIANDO;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEFENSE_POLL_MS + 100);
    });
    await waitFor(() => expect(screen.queryByText('Tentativa pausada')).not.toBeInTheDocument());
    expect(screen.getByText('em andamento')).toBeInTheDocument();
    expect(calls().every((call) => call === 'GET /v1/attempts/current/defense')).toBe(true);
  });

  it('pausada antes de a defesa começar (AWAITING_START) deixa o botão de começar travado', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({
        ...LIBERADA,
        paused: { since: '2026-12-12T15:36:00Z', frozenRemainingSeconds: null, pausedFrom: 'DEFENSE' },
      }),
    );
    await renderDefense();

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Começar a defesa/ })).toBeDisabled();
  });

  it('409 ATTEMPT_PAUSED ao responder recarrega, mostra a pausa e avisa que a resposta não foi registrada', async () => {
    let current: DefenseState = EM_ANDAMENTO;
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.method === 'POST') {
        current = {
          ...EM_ANDAMENTO,
          current: { ...EM_ANDAMENTO.current!, deadlineAt: null },
          paused: { since: '2026-12-12T15:41:00Z', frozenRemainingSeconds: 180, pausedFrom: 'DEFENSE' },
        };
        return problem(409, 'ATTEMPT_PAUSED');
      }
      return Response.json(current);
    });
    await renderDefense();

    fireEvent.change(await screen.findByRole('textbox', { name: 'Sua resposta' }), { target: { value: 'Minha resposta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar resposta' }));

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(
      'A tentativa está pausada e a resposta não foi registrada.',
      expect.anything(),
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('409 ATTEMPT_PAUSED ao começar recarrega e mostra a pausa em vez de ir ao painel', async () => {
    let current: DefenseState = LIBERADA;
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.method === 'POST') {
        current = { ...LIBERADA, paused: { since: '2026-12-12T15:36:00Z', frozenRemainingSeconds: null, pausedFrom: 'DEFENSE' } };
        return problem(409, 'ATTEMPT_PAUSED');
      }
      return Response.json(current);
    });
    await renderDefense();

    fireEvent.click(await screen.findByRole('button', { name: /Começar a defesa/ }));

    expect(await screen.findByText('Tentativa pausada')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(['PASSED', 'FAILED'] as const)('segue para o resultado com a defesa em %s', async (status) => {
    fetchMock.mockImplementation(async () => Response.json({ ...AVALIANDO, status }));
    await renderDefense();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/attempt/result'));
  });

  it('em RETRY_AVAILABLE mostra a nota, as tentativas e o prazo da nova janela, sem sair da tela (ATT-06, DEF-14)', async () => {
    fetchMock.mockImplementation(async () => Response.json(REFAZER));
    await renderDefense();

    expect(await screen.findByRole('heading', { name: 'Você fez 48 na defesa. O mínimo é 60.' })).toBeInTheDocument();
    // Cabeçalho de resultado de etapa, como a 13-06 (teoria) e o refazer do desafio.
    expect(screen.getByRole('heading', { level: 1, name: 'Resultado da defesa' })).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByText(/perguntas novas sobre o mesmo código entregue/)).toBeInTheDocument();
    // 16:00 UTC no fuso de São Paulo.
    expect(screen.getByText(/Você tem até 14 de dezembro de 2026.*13:00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Refazer a defesa/ })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/dashboard');
    // Regressão: mandar para o dashboard criava um loop, porque ele devolve para a defesa.
    expect(replace).not.toHaveBeenCalled();
  });

  it('em RETRY_AVAILABLE sem nota (não iniciou no prazo) e com o prazo vencido, omite os dois', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ ...REFAZER, result: null, startDeadlineAt: '2026-12-12T15:35:10Z' }),
    );
    await renderDefense();

    expect(
      await screen.findByRole('heading', { name: 'Sua 1ª tentativa da defesa não atingiu o mínimo de 60.' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Você tem até/)).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('refazer chama o início da defesa e passa a mostrar a geração da primeira pergunta nova (DEF-12)', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return request.method === 'POST'
        ? Response.json({ ...GERANDO, turns: [], tryNumber: 2 }, { status: 202 })
        : Response.json(REFAZER);
    });
    await renderDefense();

    fireEvent.click(await screen.findByRole('button', { name: /Refazer a defesa/ }));

    expect(await screen.findByText(/preparando a próxima pergunta/i)).toBeInTheDocument();
    expect(calls()).toContain('POST /v1/attempts/current/defense/start');
    expect(replace).not.toHaveBeenCalled();
  });

  it('mostra o erro quando refazer falha e mantém a tela', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return request.method === 'POST' ? problem(500, 'INTERNAL') : Response.json(REFAZER);
    });
    await renderDefense();

    fireEvent.click(await screen.findByRole('button', { name: /Refazer a defesa/ }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
        'Não foi possível concluir.',
        expect.objectContaining({ description: 'Tente de novo.' }),
      ),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Refazer a defesa/ })).toBeEnabled();
  });

  it('em AWAITING_START mostra a regra da 1ª tentativa e nenhum aviso de 2ª tentativa (DEF-14)', async () => {
    fetchMock.mockImplementation(async () => Response.json(LIBERADA));
    await renderDefense();

    expect(await screen.findByText(/Abaixo de 60, você tem mais uma tentativa/)).toBeInTheDocument();
    expect(screen.queryByText(/Esta é a sua 2ª tentativa/)).not.toBeInTheDocument();
  });

  it('em RETRY_AVAILABLE perdido por prazo (result nulo e missedStartDeadline) diz que o prazo para começar foi perdido', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ ...REFAZER, result: null, missedStartDeadline: true }),
    );
    await renderDefense();

    expect(
      await screen.findByRole('heading', { name: 'O prazo para começar a defesa foi perdido.' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Prazo perdido')).toBeInTheDocument();
    expect(screen.queryByText(/não atingiu o mínimo/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Refazer a defesa/ })).toBeEnabled();
  });

  it.each([404, 409])('volta ao dashboard quando a API responde %i', async (status) => {
    fetchMock.mockImplementation(async () => problem(status, 'NO_ACTIVE_ATTEMPT'));
    await renderDefense();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('oferece tentar de novo quando a carga falha', async () => {
    fetchMock.mockRejectedValueOnce(new Error('rede')).mockImplementation(async () => Response.json(LIBERADA));
    await renderDefense();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar a defesa.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('button', { name: /Começar a defesa/ })).toBeInTheDocument();
  });
});
