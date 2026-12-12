import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/i18n/messages';
import type { Schemas } from '@/lib/api/client';
import CertificatePage from './page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/certificate',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

type MyCertificate = Schemas['MyCertificate'];

// Espelha o exemplo `certificado-no-app` de `GET /v1/certificates/mine` em backend/contracts/api.openapi.yaml.
const CERTIFICADO: MyCertificate = {
  code: 'SKP-7F3K-Q9DM',
  track: 'AI_ENGINEER',
  name: 'Ana Ribeiro',
  status: 'VALID',
  issuedAt: '2026-12-12T15:44:00Z',
  expiresAt: '2028-12-12T15:44:00Z',
  finalScore: 83,
  stageScores: { theory: 87, challenge: 78, defense: 86 },
  repoUrl: 'https://github.com/anaribeiro/skillproof-ai-engineer-7f3k',
  finalSha: 'a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f',
  verifyUrl: 'https://skillproof.example/verify/SKP-7F3K-Q9DM',
  pdfUrl: '/v1/certificates/SKP-7F3K-Q9DM/pdf',
};
const PDF_BODY = '%PDF-1.7 certificado';
const NAO_ENCONTRADO = {
  type: 'about:blank',
  title: 'Certificado não encontrado',
  status: 404,
  code: 'CERTIFICATE_NOT_FOUND',
};

const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
const createObjectURL = vi.fn<(blob: Blob) => string>();
const revokeObjectURL = vi.fn<(url: string) => void>();

/** Responde `GET /v1/certificates/mine` e o PDF; o corpo do PDF é string porque o Blob do jsdom não serve ao undici. */
function serveCertificate(certificate: MyCertificate = CERTIFICADO, pdf: () => Response = () => pdfResponse()) {
  fetchMock.mockImplementation(async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/v1/certificates/mine') {
      return Response.json(certificate);
    }
    if (pathname === `/api${certificate.pdfUrl}`) {
      return pdf();
    }
    return new Response(null, { status: 500 });
  });
}

function pdfResponse() {
  return new Response(PDF_BODY, { headers: { 'Content-Type': 'application/pdf' } });
}

async function renderCertificate() {
  render(
    <NextIntlClientProvider locale="pt" timeZone="America/Sao_Paulo" messages={await getMessages('pt')}>
      <CertificatePage />
    </NextIntlClientProvider>,
  );
}

describe('tela do certificado', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  });

  afterEach(() => {
    fetchMock.mockReset();
    createObjectURL.mockReset();
    revokeObjectURL.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('CERT-04 mostra os detalhes do certificado (estado 17)', async () => {
    serveCertificate();
    await renderCertificate();

    expect(await screen.findByRole('heading', { name: 'Ana Ribeiro' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Seu certificado' })).toBeInTheDocument();
    expect(screen.getByText('AI Engineer')).toBeInTheDocument();
    const details = Object.fromEntries(
      screen.getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling?.textContent]),
    );
    expect(details).toEqual({
      Emissão: '12/12/2026',
      Validade: '12/12/2028',
      Nota: '83 / 100',
      ID: 'SKP-7F3K-Q9DM',
      Status: 'Válido',
    });
    expect(screen.getByRole('link', { name: 'Abrir página pública' })).toHaveAttribute(
      'href',
      'https://skillproof.example/verify/SKP-7F3K-Q9DM',
    );
  });

  it('CERT-04 mostra quando o certificado foi revogado', async () => {
    serveCertificate({ ...CERTIFICADO, status: 'REVOKED' });
    await renderCertificate();

    expect(await screen.findByText('Revogado')).toBeInTheDocument();
    expect(screen.queryByText('Válido')).not.toBeInTheDocument();
  });

  it.each([
    ['REVOKED', 'Revogado', 'Este certificado foi revogado e não vale mais como comprovação.'],
    ['EXPIRED', 'Expirado', 'Este certificado passou da validade.'],
  ] as const)('com status %s mostra o aviso do status e mantém o Baixar PDF', async (status, label, notice) => {
    serveCertificate({ ...CERTIFICADO, status });
    await renderCertificate();

    await screen.findByRole('heading', { name: 'Ana Ribeiro' });
    expect(screen.getByRole('status')).toHaveTextContent(notice);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Baixar PDF' })).toBeEnabled();
  });

  it('com certificado válido não mostra aviso de status', async () => {
    serveCertificate();
    await renderCertificate();

    await screen.findByRole('heading', { name: 'Ana Ribeiro' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('CERT-04 baixa o PDF do certificado', async () => {
    const downloads: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ href: this.href, download: this.download });
    });
    createObjectURL.mockReturnValue('blob:http://localhost/pdf-1');
    serveCertificate();
    await renderCertificate();

    fireEvent.click(await screen.findByRole('button', { name: 'Baixar PDF' }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0]).toEqual({ href: 'blob:http://localhost/pdf-1', download: 'skillproof-SKP-7F3K-Q9DM.pdf' });
    const pdf = createObjectURL.mock.calls[0]?.[0];
    expect(await pdf?.text()).toBe(PDF_BODY);
    expect(screen.getByRole('button', { name: 'Baixar PDF' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('CERT-04 avisa quando o PDF não pode ser baixado', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    serveCertificate(CERTIFICADO, () => Response.json(NAO_ENCONTRADO, { status: 404 }));
    await renderCertificate();

    fireEvent.click(await screen.findByRole('button', { name: 'Baixar PDF' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível baixar o PDF.');
    expect(click).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Ana Ribeiro' })).toBeInTheDocument();
  });

  it('CERT-04 copia o link de verificação', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    serveCertificate();
    await renderCertificate();

    fireEvent.click(await screen.findByRole('button', { name: 'Copiar link de verificação' }));

    expect(await screen.findByText('Link copiado')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('https://skillproof.example/verify/SKP-7F3K-Q9DM');
  });

  it('avisa quando o link não pode ser copiado', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('negado')) } });
    serveCertificate();
    await renderCertificate();

    fireEvent.click(await screen.findByRole('button', { name: 'Copiar link de verificação' }));

    expect(await screen.findByText('Não foi possível copiar o link.')).toBeInTheDocument();
    expect(screen.queryByText('Link copiado')).not.toBeInTheDocument();
  });

  it('mostra o carregamento enquanto o certificado não chega', async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    await renderCertificate();

    expect(screen.getByRole('status')).toHaveTextContent('Carregando o certificado…');
    expect(screen.queryByRole('button', { name: 'Baixar PDF' })).not.toBeInTheDocument();
  });

  it('sem certificado (CERTIFICATE_NOT_FOUND), diz que ainda não há certificado e leva ao painel', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(NAO_ENCONTRADO, { status: 404, headers: { 'Content-Type': 'application/problem+json' } }),
    );
    await renderCertificate();

    expect(await screen.findByRole('heading', { name: 'Você ainda não tem certificado.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/dashboard');
    expect(screen.queryByRole('button', { name: 'Baixar PDF' })).not.toBeInTheDocument();
  });

  it.each([
    ['500 SERVICE_UNAVAILABLE', 500, { type: 'about:blank', title: 'Erro', status: 500, code: 'SERVICE_UNAVAILABLE' }],
    ['404 de outro código', 404, { type: 'about:blank', title: 'Outro', status: 404, code: 'ATTEMPT_NOT_FOUND' }],
    ['500 sem corpo', 500, null],
  ] as const)('trata %s como falha com Tentar de novo, não como estado vazio', async (_name, status, body) => {
    fetchMock.mockImplementation(async () =>
      body
        ? Response.json(body, { status, headers: { 'Content-Type': 'application/problem+json' } })
        : new Response(null, { status }),
    );
    await renderCertificate();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o certificado.');
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Você ainda não tem certificado.' })).not.toBeInTheDocument();
  });

  it('oferece tentar de novo quando a carga falha', async () => {
    fetchMock.mockRejectedValueOnce(new Error('rede'));
    await renderCertificate();

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o certificado.');
    serveCertificate();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('heading', { name: 'Ana Ribeiro' })).toBeInTheDocument();
  });
});
