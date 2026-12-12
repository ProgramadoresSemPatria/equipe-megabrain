import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verification } from '@/features/verify/get-verification';
import { resolveLocale } from '@/i18n/locale';
import { getMessages } from '@/i18n/messages';
import VerifyNotFound from './not-found';
import VerifyPage from './page';

const API_URL = 'http://api.test';
const CODE = 'SKP-7F3K-Q9DM';
const UNKNOWN_CODE = 'SKP-7F3K-Q9DX';
const NOT_FOUND_DIGEST = 'NEXT_HTTP_ERROR_FALLBACK;404';

let acceptLanguage: string | null = 'pt-BR,pt;q=0.9';
vi.mock('next/headers', () => ({
  headers: async () => new Headers(acceptLanguage ? { 'accept-language': acceptLanguage } : {}),
}));

const push = vi.fn();
let routeCode = UNKNOWN_CODE;
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn() }),
  useParams: () => ({ code: routeCode }),
}));

// Espelham os exemplos de `GET /v1/verify/{code}` em backend/contracts/api.openapi.yaml.
const SIGNATURE: Verification['signature'] = {
  valid: true,
  algorithm: 'Ed25519',
  keyId: 'skp-2026-12',
  payloadHash: '9c4e1a7b22f0b81d5e3307ac4f19d2e6b0a1e47c93f25d18e6a7c0b4f2d91e85',
  publicKeyUrl: '/.well-known/skillproof-signing-key',
};
const EVIDENCE: NonNullable<Verification['evidence']> = {
  theory: { score: 87, weight: 0.2, correctCount: 13, total: 15 },
  challenge: {
    score: 78,
    weight: 0.4,
    testsScore: 60,
    reviewScore: 18,
    repoUrl: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
    finalSha: 'a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f',
    steps: [
      {
        number: 1,
        title: 'Busca nos documentos',
        passed: 2,
        total: 2,
        tests: [
          { name: 'test_retrieves_top_k', passed: true },
          { name: 'test_filters_by_threshold', passed: true },
        ],
      },
      {
        number: 2,
        title: 'Resposta com citações',
        passed: 1,
        total: 1,
        tests: [{ name: 'test_cites_existing_chunk', passed: true }],
      },
      {
        number: 3,
        title: 'Recusa e nova tentativa',
        passed: 1,
        total: 1,
        tests: [{ name: 'test_refuses_below_threshold', passed: true }],
      },
    ],
    review: {
      score: 18,
      maxScore: 40,
      summary: 'Separação clara entre busca, geração e validação.',
      criteria: [
        {
          id: 'CORRECTNESS',
          label: 'Corretude e casos de borda',
          score: 5,
          maxScore: 10,
          justification: 'Perguntas curtas podem ficar sem nenhum trecho por causa do limiar fixo.',
          citations: [{ path: 'src/retriever.py', startLine: 40, endLine: 43 }],
        },
      ],
    },
  },
  defense: {
    score: 86,
    weight: 0.4,
    evaluation: {
      score: 86,
      criteria: [
        {
          id: 'CODE_UNDERSTANDING',
          label: 'Compreensão do próprio código',
          score: 23,
          maxScore: 25,
          justification: 'Explicou o fluxo de busca e geração citando as próprias funções.',
          quotes: [],
        },
        {
          id: 'DECISION_JUSTIFICATION',
          label: 'Justificativa das decisões',
          score: 21,
          maxScore: 25,
          justification: 'Justificou o tamanho do chunk com experimento próprio.',
          quotes: [],
        },
      ],
    },
    turns: [
      {
        index: 1,
        question: 'Por que você escolheu chunks de 400 tokens com sobreposição de 50?',
        anchor: { path: 'src/index.py', startLine: 12, endLine: 15 },
        answer: 'Testei 200 e 800 com as perguntas do eval.',
        assessment: 'Justificou com experimento próprio e relacionou o tamanho do chunk à qualidade da citação.',
      },
      {
        index: 3,
        question: 'Seu retriever descarta trechos com score abaixo de 0,72. O que acontece com perguntas muito curtas?',
        anchor: { path: 'src/retriever.py', startLine: 40, endLine: 43 },
        answer: 'O embedding de pergunta curta carrega pouco sinal e os scores caem.',
        assessment: 'Identificou o problema no próprio código e propôs calibração com dados.',
      },
    ],
  },
  timeline: [
    { kind: 'ATTEMPT_STARTED', at: '2026-12-12T13:58:00Z', data: { track: 'AI_ENGINEER' } },
    { kind: 'THEORY_DONE', at: '2026-12-12T14:31:00Z', data: { score: 87 } },
    { kind: 'REPO_CREATED', at: '2026-12-12T14:36:00Z', data: null },
    { kind: 'STEP_ACCEPTED', at: '2026-12-12T14:52:00Z', data: { step: 1, sha: '51c0e9a4b1f2d3c4e5f6a7b8c9d0e1f2a3b4c5d6' } },
    { kind: 'STEP_ACCEPTED', at: '2026-12-12T15:19:00Z', data: { step: 2, sha: '8d24f31c0e9a4b1f2d3c4e5f6a7b8c9d0e1f2a3b' } },
    { kind: 'STEP_ACCEPTED', at: '2026-12-12T15:33:00Z', data: { step: 3, sha: 'a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f' } },
    { kind: 'DEFENSE_DONE', at: '2026-12-12T15:41:00Z', data: { score: 86 } },
    { kind: 'CERT_ISSUED', at: '2026-12-12T15:44:00Z', data: null },
  ],
};
const VALIDO: Verification = {
  code: CODE,
  status: 'VALID',
  name: 'Ana Ribeiro',
  track: 'AI_ENGINEER',
  issuedAt: '2026-12-12T15:44:00Z',
  expiresAt: '2028-12-12T15:44:00Z',
  revokedAt: null,
  finalScore: 83,
  signature: SIGNATURE,
  evidence: EVIDENCE,
};
const REVOGADO: Verification = { ...VALIDO, status: 'REVOKED', revokedAt: '2026-12-20T10:00:00Z', evidence: null };
const EXPIRADO: Verification = { ...VALIDO, status: 'EXPIRED' };
const INVALID_HASH = '4d1e09a7c3b2f88e01d6a95c7e2b3f40a8c6e1d2b7f9054c3e6a1d8b2f7c9e05';
const ASSINATURA_INVALIDA: Verification = {
  ...VALIDO,
  status: 'INVALID_SIGNATURE',
  signature: { ...SIGNATURE, valid: false, payloadHash: INVALID_HASH },
  evidence: null,
};
const NAO_ENCONTRADO = { type: 'about:blank', title: 'Certificado não encontrado', status: 404, code: 'CERTIFICATE_NOT_FOUND' };

const fetchMock = vi.fn<typeof fetch>();

function respondWith(body: unknown, status = 200) {
  fetchMock.mockResolvedValue(
    Response.json(body, {
      status,
      headers: { 'content-type': status === 200 ? 'application/json' : 'application/problem+json' },
    }),
  );
}

function lastRequest(): Request {
  return fetchMock.mock.calls.at(-1)?.[0] as Request;
}

async function withIntl(node: React.ReactNode) {
  const locale = resolveLocale(acceptLanguage);
  const messages = await getMessages(locale);
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
}

async function renderVerify(code = CODE) {
  const page = await VerifyPage({ params: Promise.resolve({ code }) });
  return withIntl(page);
}

describe('página de verificação', () => {
  beforeEach(() => {
    acceptLanguage = 'pt-BR,pt;q=0.9';
    routeCode = UNKNOWN_CODE;
    vi.stubEnv('API_URL', API_URL);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    push.mockReset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('VER-01 válido mostra status, nome, role, emissão, validade e nota final, consultando a API pelo código', async () => {
    respondWith(VALIDO);

    await renderVerify();

    expect(lastRequest().url).toBe(`${API_URL}/v1/verify/${CODE}`);
    expect(screen.getByText('Certificado válido')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Ana Ribeiro' })).toBeInTheDocument();
    expect(screen.getByText('AI Engineer')).toBeInTheDocument();
    const facts = screen.getByText('Nota final').closest('dl') as HTMLElement;
    expect(within(facts).getByText('83 de 100')).toBeInTheDocument();
    expect(within(facts).getByText('Emitido em').nextElementSibling).toHaveTextContent(/^12 de dez\.? de 2026$/);
    expect(within(facts).getByText('Válido até').nextElementSibling).toHaveTextContent(/^12 de dez\.? de 2028$/);
    expect(within(facts).getByText(CODE)).toBeInTheDocument();
  });

  it('VER-02 válido mostra a assinatura conferida, o hash do payload e o link da chave pública', async () => {
    respondWith(VALIDO);

    await renderVerify();

    expect(screen.getByText('Assinatura conferida')).toBeInTheDocument();
    expect(screen.getByText(SIGNATURE.payloadHash)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver chave pública' })).toHaveAttribute(
      'href',
      '/api/.well-known/skillproof-signing-key',
    );
  });

  it('VER-05 válido mostra o repositório, o SHA final e os testes de cada etapa sem o código', async () => {
    respondWith(VALIDO);

    await renderVerify();

    expect(screen.getByRole('link', { name: 'github.com/anaribeiro/skillproof-ai-engineer-7f3k' })).toHaveAttribute(
      'href',
      EVIDENCE.challenge.repoUrl,
    );
    expect(screen.getByText(EVIDENCE.challenge.finalSha)).toBeInTheDocument();
    expect(screen.getByText('Etapa 1 · Busca nos documentos')).toBeInTheDocument();
    expect(screen.getByText('2/2 testes')).toBeInTheDocument();
    expect(screen.getByText('test_filters_by_threshold').nextElementSibling).toHaveTextContent('passou');
    expect(screen.getByText('Testes (3 de 3 etapas)')).toBeInTheDocument();
  });

  it('VER-06 válido mostra a nota de cada etapa e as notas e justificativas por critério da revisão e da defesa', async () => {
    respondWith(VALIDO);

    await renderVerify();

    const theory = screen.getByRole('heading', { level: 3, name: 'Teoria' }).closest('section') as HTMLElement;
    expect(within(theory).getByText('87')).toBeInTheDocument();
    expect(within(theory).getByText('13 de 15')).toBeInTheDocument();
    const challenge = screen.getByRole('heading', { level: 3, name: 'Code challenge' }).closest('section') as HTMLElement;
    expect(within(challenge).getByText('78')).toBeInTheDocument();
    expect(within(challenge).getByText('18 de 40')).toBeInTheDocument();
    const defense = screen.getByRole('heading', { level: 3, name: 'Defesa técnica' }).closest('section') as HTMLElement;
    expect(within(defense).getByText('86')).toBeInTheDocument();
    expect(within(defense).getByText('Compreensão do próprio código').nextElementSibling).toHaveTextContent('23 de 25');
    expect(screen.getByText(EVIDENCE.challenge.review.criteria[0]!.justification)).toBeInTheDocument();
    expect(screen.getByText(EVIDENCE.defense.evaluation.criteria[1]!.justification)).toBeInTheDocument();
  });

  it('VER-08 válido mostra as perguntas da defesa, as respostas e a justificativa da IA', async () => {
    respondWith(VALIDO);

    await renderVerify();

    for (const turn of EVIDENCE.defense.turns) {
      const card = screen.getByText(`Pergunta ${turn.index}`).closest('li') as HTMLElement;
      expect(within(card).getByText(turn.question)).toBeInTheDocument();
      expect(within(card).getByText(turn.answer)).toBeInTheDocument();
      expect(within(card).getByText(turn.assessment)).toBeInTheDocument();
    }
  });

  it('VER-09 válido mostra a linha do tempo em ordem, com os horários do servidor', async () => {
    respondWith(VALIDO);

    await renderVerify();

    const timeline = screen.getByRole('heading', { level: 2, name: 'Linha do tempo' }).closest('section') as HTMLElement;
    const rows = within(timeline).getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatch(/13:58.*Tentativa iniciada na trilha AI Engineer$/);
    expect(rows[1]).toMatch(/14:31.*Teoria concluída com 87$/);
    expect(rows[2]).toMatch(/14:36.*Repositório criado a partir do template$/);
    expect(rows[3]).toMatch(/14:52.*Etapa 1 aceita no commit 51c0e9a$/);
    expect(rows[5]).toMatch(/15:33.*Etapa 3 aceita no commit a3f9c21$/);
    expect(rows[6]).toMatch(/15:41.*Defesa técnica concluída com 86$/);
    expect(rows[7]).toMatch(/12 de dez\.? de 2026.*15:44.*Certificado emitido$/);
  });

  describe('CHALLENGE_CLOSED na linha do tempo (VER-09, VER-11)', () => {
    /** Mesma linha do exemplo `certificado-valido` do contrato, inserida entre a etapa 3 e a defesa. */
    function withClosed(data: Record<string, unknown> | null): Verification {
      const closed = { kind: 'CHALLENGE_CLOSED', at: '2026-12-12T15:34:00Z', data } as const;
      const timeline = [...EVIDENCE.timeline];
      timeline.splice(6, 0, closed);
      return { ...VALIDO, evidence: { ...EVIDENCE, timeline } };
    }
    function closedRow() {
      const timeline = screen.getByRole('heading', { level: 2, name: 'Linha do tempo' }).closest('section') as HTMLElement;
      return within(timeline)
        .getAllByRole('listitem')
        .find((row) => row.textContent?.includes('Code challenge encerrado')) as HTMLElement;
    }

    it('mostra o motivo, as etapas concluídas e o commit final', async () => {
      respondWith(
        withClosed({ reason: 'FINISHED', finalSha: 'a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f', stepsDone: 3 }),
      );

      await renderVerify();

      expect(closedRow().textContent).toMatch(
        /15:34.*Code challenge encerrado.*finalizado pelo candidato · 3 de 3 etapas concluídas · commit final a3f9c21$/,
      );
    });

    it('com o prazo esgotado e uma etapa, mostra o motivo do prazo', async () => {
      respondWith(withClosed({ reason: 'DEADLINE', finalSha: '51c0e9a4b1f2d3c4e5f6a7b8c9d0e1f2a3b4c5d6', stepsDone: 1 }));

      await renderVerify();

      expect(closedRow().textContent).toMatch(/prazo esgotado · 1 de 3 etapas concluídas · commit final 51c0e9a$/);
    });

    it('sem dados (ou sem commit final) mostra só o que o contrato trouxe', async () => {
      respondWith(withClosed({ reason: 'DEADLINE', stepsDone: 0 }));

      await renderVerify();

      expect(closedRow().textContent).toMatch(/Code challenge encerrado.*prazo esgotado · 0 de 3 etapas concluídas$/);
      expect(closedRow().textContent).not.toMatch(/commit final/);
    });

    it('sem data do evento mostra só "Code challenge encerrado"', async () => {
      respondWith(withClosed(null));

      await renderVerify();

      expect(closedRow().textContent).toMatch(/Code challenge encerrado$/);
    });

    it('não exibe campo fora do contrato nem motivo desconhecido, e a página segue sem questões da teoria', async () => {
      respondWith(
        withClosed({ reason: 'ALGO_NOVO', stepsDone: 2, integritySignals: 7, theoryQuestions: ['Q1'], note: 'segredo' }),
      );

      await renderVerify();

      expect(closedRow().textContent).toMatch(/Code challenge encerrado.*2 de 3 etapas concluídas$/);
      expect(closedRow().textContent).not.toMatch(/ALGO_NOVO|segredo|Q1|7/);
      expect(screen.queryByText(/integritySignals|theoryQuestions/)).not.toBeInTheDocument();
      expect(screen.getByText(/As questões da teoria não são publicadas/)).toBeInTheDocument();
    });
  });

  it('VER-01 revogado mostra o status Revogado com a data da revogação e sem evidências', async () => {
    respondWith(REVOGADO);

    await renderVerify();

    expect(screen.getByText('Certificado revogado')).toBeInTheDocument();
    expect(screen.queryByText('Certificado válido')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Ana Ribeiro' })).toBeInTheDocument();
    expect(
      screen.getByText(/^Este certificado foi revogado pelo Skillproof em 20 de dez\.? de 2026 e não vale como prova de competência\.$/),
    ).toBeInTheDocument();
    expect(screen.getByText('83 de 100')).toBeInTheDocument();
    expect(screen.getByText('A assinatura digital continua conferindo; o que mudou foi o status.')).toBeInTheDocument();
    expect(screen.queryByText('Linha do tempo')).not.toBeInTheDocument();
    expect(screen.queryByText('Notas')).not.toBeInTheDocument();
    expect(screen.queryByText(EVIDENCE.challenge.finalSha)).not.toBeInTheDocument();
  });

  it('VER-12 expirado mostra o status Expirado com o fim da validade e mantém as evidências', async () => {
    respondWith(EXPIRADO);

    await renderVerify();

    expect(screen.getByText('Certificado expirado')).toBeInTheDocument();
    expect(screen.queryByText('Certificado válido')).not.toBeInTheDocument();
    expect(screen.getByText(/^A validade deste certificado terminou em 12 de dez\.? de 2028\.$/)).toBeInTheDocument();
    expect(screen.getByText('A nota e as evidências da avaliação continuam públicas para consulta.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Linha do tempo' })).toBeInTheDocument();
    expect(screen.getByText(EVIDENCE.challenge.finalSha)).toBeInTheDocument();
  });

  it('VER-03 assinatura inválida mostra "Assinatura inválida" no lugar de Válido, com o hash calculado e sem evidências', async () => {
    respondWith(ASSINATURA_INVALIDA);

    await renderVerify();

    expect(screen.getByText('Assinatura inválida')).toBeInTheDocument();
    expect(screen.queryByText('Certificado válido')).not.toBeInTheDocument();
    expect(screen.queryByText('Assinatura conferida')).not.toBeInTheDocument();
    expect(screen.getByText('Não use este certificado como prova.')).toBeInTheDocument();
    expect(screen.getByText('Hash calculado').nextElementSibling).toHaveTextContent(INVALID_HASH);
    expect(screen.queryByText('83 de 100')).not.toBeInTheDocument();
    expect(screen.queryByText('Linha do tempo')).not.toBeInTheDocument();
  });

  it.each([
    ['VALID', VALIDO, 'Certificado válido', '83 de 100'],
    ['EXPIRED', EXPIRADO, 'Certificado expirado', '83 de 100'],
  ] as const)('com %s e evidence null mostra o cabeçalho e avisa que as evidências não estão disponíveis', async (_status, verification, badge, score) => {
    respondWith({ ...verification, evidence: null });

    await renderVerify();

    expect(screen.getByText(badge)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Ana Ribeiro' })).toBeInTheDocument();
    expect(screen.getByText('AI Engineer')).toBeInTheDocument();
    expect(screen.getByText(score)).toBeInTheDocument();
    expect(screen.getByText(CODE)).toBeInTheDocument();
    expect(screen.getByText(SIGNATURE.payloadHash)).toBeInTheDocument();
    expect(screen.getByText('As evidências desta avaliação não estão disponíveis no momento.')).toBeInTheDocument();
    expect(screen.queryByText('Linha do tempo')).not.toBeInTheDocument();
    expect(screen.queryByText('A nota e as evidências da avaliação continuam públicas para consulta.')).not.toBeInTheDocument();
  });

  it.each([
    ['REVOKED', REVOGADO],
    ['INVALID_SIGNATURE', ASSINATURA_INVALIDA],
  ] as const)('com %s e evidence null não mostra o aviso de evidências indisponíveis', async (_status, verification) => {
    respondWith(verification);

    await renderVerify();

    expect(screen.queryByText('As evidências desta avaliação não estão disponíveis no momento.')).not.toBeInTheDocument();
  });

  it.each([
    ['VALID', VALIDO],
    ['EXPIRED', EXPIRADO],
  ] as const)('com %s e evidence presente não mostra o aviso de evidências indisponíveis', async (_status, verification) => {
    respondWith(verification);

    await renderVerify();

    expect(screen.queryByText('As evidências desta avaliação não estão disponíveis no momento.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Linha do tempo' })).toBeInTheDocument();
  });

  it('I18N-02 evidence null em inglês mostra o aviso traduzido', async () => {
    acceptLanguage = 'en-US,en;q=0.9';
    respondWith({ ...VALIDO, evidence: null });

    await renderVerify();

    expect(screen.getByText('The evidence for this assessment is not available right now.')).toBeInTheDocument();
  });

  it('VER-04 código que a API não conhece devolve 404 (notFound)', async () => {
    respondWith(NAO_ENCONTRADO, 404);

    await expect(VerifyPage({ params: Promise.resolve({ code: UNKNOWN_CODE }) })).rejects.toMatchObject({
      digest: NOT_FOUND_DIGEST,
    });
    expect(lastRequest().url).toBe(`${API_URL}/v1/verify/${UNKNOWN_CODE}`);
  });

  it('VER-04 código fora do formato SKP-XXXX-XXXX devolve 404 sem consultar a API', async () => {
    await expect(VerifyPage({ params: Promise.resolve({ code: 'nao-existe' }) })).rejects.toMatchObject({
      digest: NOT_FOUND_DIGEST,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('VER-04 erro da API diferente de 404 não vira "não encontrado"', async () => {
    respondWith({ type: 'about:blank', title: 'Erro interno', status: 500, code: 'INTERNAL' }, 500);

    const failure = VerifyPage({ params: Promise.resolve({ code: CODE }) });

    await expect(failure).rejects.toThrow('respondeu 500');
    await expect(failure).rejects.not.toMatchObject({ digest: NOT_FOUND_DIGEST });
  });

  it('VER-04 a tela de não encontrado mostra "Certificado não encontrado" com o código pedido', async () => {
    await withIntl(<VerifyNotFound />);

    expect(screen.getByRole('heading', { level: 1, name: 'Certificado não encontrado' })).toBeInTheDocument();
    expect(screen.getByText(/Nenhum certificado tem o código/)).toHaveTextContent(`Nenhum certificado tem o código ${UNKNOWN_CODE}`);
  });

  it('VER-04 "Conferir" na tela de não encontrado leva ao código digitado, em maiúsculas', async () => {
    await withIntl(<VerifyNotFound />);

    const main = screen.getByRole('main');
    const input = within(main).getByRole('textbox', { name: 'Código do certificado' });
    fireEvent.change(input, { target: { value: ' skp-7f3k-q9dm ' } });
    fireEvent.click(within(main).getByRole('button', { name: 'Conferir' }));

    expect(push).toHaveBeenCalledWith(`/verify/${CODE}`);
  });

  it('I18N-01 navegador pt-BR recebe a verificação em português e repassa o idioma à API', async () => {
    acceptLanguage = 'pt-BR,pt;q=0.9,en;q=0.8';
    respondWith(VALIDO);

    await renderVerify();

    expect(lastRequest().headers.get('accept-language')).toBe('pt-BR,pt;q=0.9,en;q=0.8');
    expect(screen.getByText('Certificado válido')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Linha do tempo' })).toBeInTheDocument();
  });

  it('I18N-02 navegador en-US recebe a verificação em inglês e repassa o idioma à API', async () => {
    acceptLanguage = 'en-US,en;q=0.9';
    respondWith(VALIDO);

    await renderVerify();

    expect(lastRequest().headers.get('accept-language')).toBe('en-US,en;q=0.9');
    expect(screen.getByText('Valid certificate')).toBeInTheDocument();
    expect(screen.getByText('83 out of 100')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Timeline' })).toBeInTheDocument();
    expect(screen.queryByText('Certificado válido')).not.toBeInTheDocument();
  });

  it('I18N-02 navegador en-US vê "Certificate not found" no código inexistente', async () => {
    acceptLanguage = 'en-US';

    await withIntl(<VerifyNotFound />);

    expect(screen.getByRole('heading', { level: 1, name: 'Certificate not found' })).toBeInTheDocument();
  });
});
