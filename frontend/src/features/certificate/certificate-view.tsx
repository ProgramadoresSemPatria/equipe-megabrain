'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { CARD, PRIMARY_BUTTON } from '@/features/challenge/styles';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';

type MyCertificate = Schemas['MyCertificate'];
type CertificateStatus = MyCertificate['status'];

/**
 * Quanto tempo o endereço temporário do PDF continua valendo depois do clique. Revogar na hora
 * pode cortar o download em alguns navegadores; não é prazo de negócio, por isso não vem do config.
 */
const PDF_URL_TTL_MS = 10_000;

const STATUS_TONE: Record<CertificateStatus, string> = {
  VALID: 'text-pass',
  REVOKED: 'text-fail',
  EXPIRED: 'text-warn',
};

/** Aviso em destaque acima do card quando o certificado não está válido (o status vem do `GET /v1/certificates/mine`). */
const STATUS_NOTE_TONE = {
  REVOKED: 'border-fail-border bg-fail-bg text-fail',
  EXPIRED: 'border-warn-border bg-warn-bg text-warn',
} as const;

/** Como o SECONDARY_BUTTON, com menos recuo lateral para "Copiar link de verificação" caber numa linha do painel. */
const ACTION_BUTTON =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-control border border-card-border px-3 text-small font-bold transition-colors hover:bg-option disabled:opacity-50';

/** Baixa o PDF pela API (com a sessão renovada se preciso) e entrega ao navegador como arquivo. */
async function downloadPdf(code: string): Promise<boolean> {
  try {
    const { data } = await browserApi().GET('/v1/certificates/{code}/pdf', {
      params: { path: { code } },
      parseAs: 'blob',
    });
    if (!data) {
      return false;
    }
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `skillproof-${code}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), PDF_URL_TTL_MS);
    return true;
  } catch {
    return false;
  }
}

function DownloadPdfButton({ code }: { code: string }) {
  const t = useTranslations('Certificate.actions');
  const [status, setStatus] = useState<'idle' | 'downloading' | 'error'>('idle');

  async function download() {
    setStatus('downloading');
    setStatus((await downloadPdf(code)) ? 'idle' : 'error');
  }

  return (
    <>
      <button type="button" onClick={() => void download()} disabled={status === 'downloading'} className={`${PRIMARY_BUTTON} w-full`}>
        <DownloadIcon />
        {t('downloadPdf')}
      </button>
      {status === 'downloading' && (
        <span role="status" className="text-small text-fg-muted">
          {t('downloading')}
        </span>
      )}
      {status === 'error' && (
        <span role="alert" className="text-small text-fail">
          {t('downloadError')}
        </span>
      )}
    </>
  );
}

function CopyLinkButton({ url }: { url: string }) {
  const t = useTranslations('Certificate.actions');
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('error');
    }
  }

  return (
    <>
      <button type="button" onClick={() => void copy()} className={ACTION_BUTTON}>
        <LinkIcon />
        {t('copyLink')}
      </button>
      {status !== 'idle' && (
        <span role="status" className={`text-small ${status === 'copied' ? 'text-pass' : 'text-fail'}`}>
          {status === 'copied' ? t('copied') : t('copyError')}
        </span>
      )}
    </>
  );
}

function Detail({ label, children, mono = false }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div>
      <dt className="text-caption text-fg-subtle">{label}</dt>
      <dd className={`mt-1 font-bold ${mono ? 'font-mono text-code' : 'text-small'}`}>{children}</dd>
    </div>
  );
}

function CertificateCard({ certificate }: { certificate: MyCertificate }) {
  const t = useTranslations('Certificate');
  const format = useFormatter();
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'short' });

  return (
    <section className="rounded-card border border-purple p-3">
      <div className={`${CARD} flex flex-col gap-8`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Logo className="text-body" />
          <span className="text-caption font-bold tracking-widest text-fg-subtle uppercase">{t('card.kind')}</span>
        </div>
        <div>
          <p className="text-small text-fg-muted">{t('card.certify')}</p>
          <h2 className="mt-3 font-title text-title-1 leading-tight font-bold break-words">{certificate.name}</h2>
          <p className="mt-4 max-w-2xl text-small text-fg-muted">{t('card.body')}</p>
          <p className="mt-3 font-title text-title-2 font-bold text-lilac">{t(`tracks.${certificate.track}`)}</p>
        </div>
        <dl className="flex flex-wrap items-end justify-between gap-6">
          <div className="flex flex-wrap gap-8">
            <Detail label={t('card.issued')}>{date(certificate.issuedAt)}</Detail>
            <Detail label={t('card.expires')}>{date(certificate.expiresAt)}</Detail>
            <Detail label={t('card.score')}>{t('card.scoreValue', { score: certificate.finalScore })}</Detail>
          </div>
          <Detail label={t('card.code')} mono>
            {certificate.code}
          </Detail>
        </dl>
      </div>
    </section>
  );
}

function ActionsPanel({ certificate }: { certificate: MyCertificate }) {
  const t = useTranslations('Certificate');
  return (
    <aside className={`${CARD} flex flex-col gap-3`}>
      <h2 className="mb-2 font-title text-title-3 font-bold">{t('actions.title')}</h2>
      <DownloadPdfButton code={certificate.code} />
      <CopyLinkButton url={certificate.verifyUrl} />
      <a href={certificate.verifyUrl} target="_blank" rel="noopener noreferrer" className={ACTION_BUTTON}>
        <ExternalIcon />
        {t('actions.openPublic')}
      </a>
      <button type="button" disabled className={`${ACTION_BUTTON} border-transparent bg-option text-fg-faint`}>
        {t('actions.linkedin')}
      </button>
      <dl className="mt-3 border-t border-line pt-4">
        <dt className="text-caption text-fg-subtle">{t('actions.status')}</dt>
        <dd className={`mt-1 text-small font-bold ${STATUS_TONE[certificate.status]}`}>{t(`status.${certificate.status}`)}</dd>
      </dl>
    </aside>
  );
}

/** Estado 17 do design: o certificado como fica no app, com as ações ao lado. */
export function CertificateView({ certificate }: { certificate: MyCertificate }) {
  const t = useTranslations('Certificate');
  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-title text-title-1 font-bold">
          {t.rich('title', { accent: (chunks) => <span className="text-lilac">{chunks}</span> })}
        </h1>
        <p className="mt-2 text-small text-fg-muted">{t('subtitle')}</p>
      </header>
      {certificate.status !== 'VALID' && (
        <p role="status" className={`rounded-option border px-5 py-3 text-small font-bold ${STATUS_NOTE_TONE[certificate.status]}`}>
          {t(`statusNote.${certificate.status}`)}
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <CertificateCard certificate={certificate} />
        <ActionsPanel certificate={certificate} />
      </div>
    </div>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function DownloadIcon() {
  return (
    <Icon>
      <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />
    </Icon>
  );
}

function LinkIcon() {
  return (
    <Icon>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </Icon>
  );
}

function ExternalIcon() {
  return (
    <Icon>
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </Icon>
  );
}
