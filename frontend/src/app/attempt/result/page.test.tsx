import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESULT_POLL_MS } from '@/features/result/result';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import ResultPage from './page';

const replace = vi.fn();
const router = { push: vi.fn(), replace };
vi.mock('next/navigation', () => ({
  usePathname: () => '/attempt/result',
  useRouter: () => router,
}));

type ResultState = Schemas['ResultState'];

// Espelham os exemplos de `GET /v1/attempts/current/result` em backend/contracts/api.openapi.yaml.
const DEFENSE: NonNullable<ResultState['defense']> = {
  score: 86,
  criteria: [
    { id: 'CODE_UNDERSTANDING', label: 'Compreensão do próprio código', score: 23, maxScore: 25, justification: 'ok', quotes: [] },
    { id: 'DECISION_JUSTIFICATION', label: 'Justificativa das decisões', score: 21, maxScore: 25, justification: 'ok', quotes: [] },
  ],
};
const REVIEW: NonNullable<ResultState['review']> = {
  score: 18,
  maxScore: 40,
  summary: 'ok',
  criteria: [],
};
const THRESHOLDS = { stageMinimum: 60, finalMinimum: 70 };
const APROVADO: ResultState = {
  attemptId: '7d1c2a4e-5b6f-4c3d-9e8a-1f2b3c4d5e6f',
  track: 'AI_ENGINEER',
  status: 'APPROVED',
  attemptStatus: 'APPROVED',
  pausedFrom: null,
  failureReason: null,
  failedStage: null,
  stages: [
    { stage: 'THEORY', score: 87, weight: 0.2, points: 17.4 },
    { stage: 'CHALLENGE', score: 78, weight: 0.4, points: 31.2 },
    { stage: 'DEFENSE', score: 86, weight: 0.4, points: 34.4 },
  ],
  finalScore: 83,
  thresholds: THRESHOLDS,
  review: REVIEW,
  defense: DEFENSE,
  cooldownUntil: null,
  certificate: {
    code: 'SP-8F3K-2M9Q',
    track: 'AI_ENGINEER',
    status: 'VALID',
    issuedAt: '2026-12-12T15:44:00Z',
    expiresAt: '2028-12-12T15:44:00Z',
    finalScore: 83,
    verifyUrl: 'https://skillproof.example/verify/SP-8F3K-2M9Q',
  },
} as ResultState;
const REPROVADO: ResultState = {
  ...APROVADO,
  attemptId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  status: 'FAILED',
  attemptStatus: 'FAILED',
  failureReason: 'FINAL_BELOW_MINIMUM',
  stages: [
    { stage: 'THEORY', score: 81, weight: 0.2, points: 16.2 },
    { stage: 'CHALLENGE', score: 62, weight: 0.4, points: 24.8 },
    { stage: 'DEFENSE', score: 61, weight: 0.4, points: 24.4 },
  ],
  finalScore: 65,
  cooldownUntil: '2026-12-15T15:44:00Z',
  certificate: null,
};
const REPROVADO_NA_ETAPA: ResultState = {
  ...REPROVADO,
  track: 'FULL_STACK',
  failureReason: 'STAGE_FAILED_TWICE',
  failedStage: 'THEORY',
  stages: [
    { stage: 'THEORY', score: 47, weight: 0.2, points: null },
    { stage: 'CHALLENGE', score: null, weight: 0.4, points: null },
    { stage: 'DEFENSE', score: null, weight: 0.4, points: null },
  ],
  finalScore: null,
  review: null,
  defense: null,
  cooldownUntil: '2026-12-15T14:40:00Z',
};
// Exemplo `resultado-calculando`: só em `EVALUATING` o resultado final está sendo calculado.
const PENDENTE: ResultState = {
  ...REPROVADO_NA_ETAPA,
  status: 'PENDING',
  attemptStatus: 'EVALUATING',
  failureReason: null,
  failedStage: null,
};

const fetchMock = vi.fn<typeof fetch>();

async function renderResult() {
  render(
    <NextIntlClientProvider locale="pt" timeZone="America/Sao_Paulo" messages={await getMessages('pt')}>
      <ResultPage />
    </NextIntlClientProvider>,
  );
}

describe('tela do resultado', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    replace.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('aprovado: mostra a nota final, as notas por etapa e o certificado (RES-04, 08)', async () => {
    fetchMock.mockImplementation(async () => Response.json(APROVADO));
    await renderResult();

    expect(await screen.findByText('Aprovada')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /AI Engineer emitida/ })).toBeInTheDocument();
    expect(screen.getByText(/Nota final 83\. O mínimo é 70/)).toBeInTheDocument();
    expect(screen.getByText(/vale até 12 de dezembro de 2028/)).toBeInTheDocument();
    const stages: Array<[string, string]> = [
      ['Avaliação teórica', '87'],
      ['Code challenge', '78'],
      ['Defesa técnica', '86'],
    ];
    for (const [stage, score] of stages) {
      const card = screen.getAllByText(stage)[0]?.closest('div')?.parentElement as HTMLElement;
      expect(within(card).getByText(score)).toBeInTheDocument();
    }
    expect(screen.getAllByText('Peso 40%')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Ver certificado' })).toHaveAttribute('href', '/certificate');
    // As notas por critério e a conta da nota final.
    expect(screen.getByText('Compreensão do próprio código')).toBeInTheDocument();
    expect(screen.getByText('23 / 25')).toBeInTheDocument();
    expect(screen.getByText('18 / 40')).toBeInTheDocument();
    expect(screen.getByText(/0,2 × 87 \+ 0,4 × 78 \+ 0,4 × 86 =/)).toBeInTheDocument();
    expect(screen.queryByText('Como a nota final foi calculada')).not.toBeInTheDocument();
  });

  it('aprovado com o certificado ainda sendo emitido: não mostra "Não aprovada"', async () => {
    fetchMock.mockImplementation(async () => Response.json({ ...APROVADO, certificate: null }));
    await renderResult();

    expect(await screen.findByText('Aprovada')).toBeInTheDocument();
    expect(screen.getByText(/está sendo emitido/)).toBeInTheDocument();
    expect(screen.queryByText('Não aprovada')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver certificado' })).not.toBeInTheDocument();
  });

  it('aprovado sem certificado: consulta de novo até a emissão sair', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current: ResultState = { ...APROVADO, certificate: null };
    fetchMock.mockImplementation(async () => Response.json(current));
    await renderResult();

    expect(await screen.findByText(/está sendo emitido/)).toBeInTheDocument();

    current = APROVADO;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESULT_POLL_MS + 100);
    });

    expect(await screen.findByRole('link', { name: 'Ver certificado' })).toBeInTheDocument();
    expect(screen.queryByText(/está sendo emitido/)).not.toBeInTheDocument();
  });

  it('aprovado com o certificado revogado: não diz que ele vale até uma data', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ ...APROVADO, certificate: { ...APROVADO.certificate!, status: 'REVOKED' } }),
    );
    await renderResult();

    expect(await screen.findByText(/Seu certificado foi revogado/)).toBeInTheDocument();
    expect(screen.queryByText(/vale até/)).not.toBeInTheDocument();
  });

  it('aprovado: copia o link de verificação', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    fetchMock.mockImplementation(async () => Response.json(APROVADO));
    await renderResult();

    fireEvent.click(await screen.findByRole('button', { name: 'Copiar link de verificação' }));

    expect(writeText).toHaveBeenCalledWith('https://skillproof.example/verify/SP-8F3K-2M9Q');
    expect(await screen.findByText('Link copiado')).toBeInTheDocument();
  });

  it('reprovado: mostra a nota, a data da carência e como a nota foi calculada (RES-03, RES-04, 13-16)', async () => {
    fetchMock.mockImplementation(async () => Response.json(REPROVADO));
    await renderResult();

    expect(await screen.findByText('Não aprovada')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nota final 65. O mínimo é 70.' })).toBeInTheDocument();
    expect(screen.getByText(/a partir de 15 de dezembro de 2026 às 12:44/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/dashboard');
    expect(screen.queryByRole('link', { name: 'Ver certificado' })).not.toBeInTheDocument();

    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row').map((row) => within(row).queryAllByRole('cell').map((cell) => cell.textContent));
    expect(rows[1]).toEqual(['81', '20%', '16,2']);
    expect(rows[2]).toEqual(['62', '40%', '24,8']);
    expect(rows[3]).toEqual(['61', '40%', '24,4']);
    expect(rows[4]).toEqual(['', '', '65']);
  });

  it('reprovado na etapa: diz qual etapa falhou e não mostra nota final', async () => {
    fetchMock.mockImplementation(async () => Response.json(REPROVADO_NA_ETAPA));
    await renderResult();

    expect(await screen.findByRole('heading', { name: 'Reprovada em Avaliação teórica.' })).toBeInTheDocument();
    expect(screen.getByText(/nas duas tentativas/)).toBeInTheDocument();
    expect(screen.getByText(/a partir de 15 de dezembro de 2026 às 11:40/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver notas por critério' })).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('consulta de novo enquanto o resultado está pendente', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current: ResultState = PENDENTE;
    fetchMock.mockImplementation(async () => Response.json(current));
    await renderResult();

    expect(await screen.findByText('Calculando o resultado…')).toBeInTheDocument();

    current = REPROVADO;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESULT_POLL_MS + 100);
    });
    expect(await screen.findByText('Não aprovada')).toBeInTheDocument();
  });

  it.each([
    ['THEORY', null, '/attempt/theory'],
    ['CHALLENGE', null, '/attempt/challenge'],
    ['ANALYZING', null, '/attempt/analysis'],
    ['DEFENSE', null, '/attempt/defense'],
    ['PAUSED', 'DEFENSE', '/attempt/defense'],
    ['PAUSED', 'CHALLENGE', '/attempt/challenge'],
    ['PAUSED', 'ANALYZING', '/attempt/analysis'],
    ['PAUSED', 'EVALUATING', '/attempt/defense'],
  ] as const)('pendente com attemptStatus %s e pausedFrom %s leva para %s, sem "Calculando"', async (attemptStatus, pausedFrom, href) => {
    fetchMock.mockImplementation(async () => Response.json({ ...PENDENTE, attemptStatus, pausedFrom }));
    await renderResult();

    await waitFor(() => expect(replace).toHaveBeenCalledWith(href));
    expect(screen.queryByText('Calculando o resultado…')).not.toBeInTheDocument();
  });

  it('só mostra "Calculando" em EVALUATING e não redireciona', async () => {
    fetchMock.mockImplementation(async () => Response.json(PENDENTE));
    await renderResult();

    expect(await screen.findByText('Calculando o resultado…')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('500 DATA_CORRUPTED mostra mensagem própria, sem "Tentar de novo" e sem consultar de novo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementation(async () =>
      Response.json(
        { type: 'about:blank', title: 'Dado inválido', status: 500, code: 'DATA_CORRUPTED' },
        { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    await renderResult();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível montar o seu resultado.');
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
    const before = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESULT_POLL_MS * 3);
    });
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it('volta ao dashboard sem tentativa (404)', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(
        { type: 'about:blank', title: 'NO_ACTIVE_ATTEMPT', status: 404, code: 'NO_ACTIVE_ATTEMPT' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    await renderResult();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('oferece tentar de novo quando a carga falha', async () => {
    fetchMock.mockRejectedValueOnce(new Error('rede')).mockImplementation(async () => Response.json(APROVADO));
    await renderResult();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o resultado.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Aprovada')).toBeInTheDocument();
  });
});
