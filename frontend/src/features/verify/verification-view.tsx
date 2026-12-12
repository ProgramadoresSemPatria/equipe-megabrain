import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { CARD, SECONDARY_BUTTON } from '@/features/challenge/styles';
import type { Verification } from './get-verification';

type Status = Verification['status'];
type Evidence = NonNullable<Verification['evidence']>;
type TimelineEvent = Evidence['timeline'][number];

const PERCENT = 100;
const SHORT_SHA = 7;
/** A API mostra só horários do servidor (VER-09); a página os exibe em UTC, igual para todo visitante. */
const DATE = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' } as const;
const DATE_TIME = { ...DATE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
/** A chave pública fica na raiz da API; o navegador chega à API pelo prefixo `/api` (AUTH-07). */
const API_PREFIX = '/api';
const HTTP_URL = /^https?:\/\//;

/** Evidências só com Válido e Expirado; Revogado e Assinatura inválida mostram só o cabeçalho (spec, exceção a VER-05..09). */
const SHOWS_EVIDENCE: Record<Status, boolean> = {
  VALID: true,
  EXPIRED: true,
  REVOKED: false,
  INVALID_SIGNATURE: false,
};

const BADGE_TONE: Record<Status, string> = {
  VALID: 'bg-pass-bg text-pass',
  EXPIRED: 'bg-warn-bg text-warn',
  REVOKED: 'bg-fail-bg text-fail',
  INVALID_SIGNATURE: 'bg-fail-bg text-fail',
};

const CARD_BORDER: Record<Status, string> = {
  VALID: 'border-card-border',
  EXPIRED: 'border-warn-border',
  REVOKED: 'border-fail-border',
  INVALID_SIGNATURE: 'border-fail-border',
};

const STATUS_ICON: Record<Status, ReactNode> = {
  VALID: <path d="M5 12l5 5L20 7" />,
  EXPIRED: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  REVOKED: <path d="M6 6l12 12M18 6L6 18" />,
  INVALID_SIGNATURE: (
    <>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v4M12 17v.5" />
    </>
  ),
};

function Icon({ children, className = 'size-4' }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Link externo só para http(s); um endereço com outro esquema vira texto. */
function safeHref(url: string): string | null {
  if (url.startsWith('/')) {
    return `${API_PREFIX}${url}`;
  }
  return HTTP_URL.test(url) ? url : null;
}

function StatusBadge({ status }: { status: Status }) {
  const t = useTranslations('Verify.status');
  return (
    <p className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-caption font-bold ${BADGE_TONE[status]}`}>
      <Icon className="size-3.5">{STATUS_ICON[status]}</Icon>
      {t(status)}
    </p>
  );
}

function Identity({ verification }: { verification: Verification }) {
  const t = useTranslations('Verify.tracks');
  return (
    <>
      <h1 className="mt-4 font-title text-title-1 leading-tight font-bold">{verification.name}</h1>
      <p className="mt-1 font-bold text-lilac">{t(verification.track)}</p>
    </>
  );
}

function Facts({ verification }: { verification: Verification }) {
  const t = useTranslations('Verify.facts');
  const format = useFormatter();
  const items = [
    { label: t('finalScore'), value: t('finalScoreValue', { score: verification.finalScore }) },
    { label: t('issuedAt'), value: format.dateTime(new Date(verification.issuedAt), DATE) },
    { label: t('expiresAt'), value: format.dateTime(new Date(verification.expiresAt), DATE) },
  ];

  return (
    <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4 rounded-option bg-option px-5 py-4">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-caption text-fg-subtle">{item.label}</dt>
          <dd className="mt-1 font-bold">{item.value}</dd>
        </div>
      ))}
      <div>
        <dt className="text-caption text-fg-subtle">{t('code')}</dt>
        <dd className="mt-1 font-mono">{verification.code}</dd>
      </div>
    </dl>
  );
}

function Hash({ label, hash }: { label: string; hash: string }) {
  return (
    <div className="mt-5">
      <p className="text-caption text-fg-subtle">{label}</p>
      <p className="mt-1 font-mono text-code break-all">{hash}</p>
    </div>
  );
}

function Note({ title, body, danger = false }: { title: string; body?: string; danger?: boolean }) {
  return (
    <div
      className={`mt-5 flex gap-4 rounded-option border px-5 py-4 ${danger ? 'border-fail-border bg-fail-bg' : 'border-card-border bg-option'}`}
    >
      <span
        className={`flex size-8 items-center justify-center rounded-control border ${danger ? 'border-fail-border text-fail' : 'border-card-border text-fg-muted'}`}
      >
        <Icon>{danger ? STATUS_ICON.INVALID_SIGNATURE : <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" /></>}</Icon>
      </span>
      <div>
        <p className="font-bold">{title}</p>
        {body && <p className="mt-1 text-small text-fg-muted">{body}</p>}
      </div>
    </div>
  );
}

/** Painel lateral da tela 10: resultado da conferência Ed25519 e hash do payload (VER-02). */
function SignaturePanel({ signature }: { signature: Verification['signature'] }) {
  const t = useTranslations('Verify.signature');
  const href = safeHref(signature.publicKeyUrl);
  return (
    <aside className="rounded-card border border-pass-border bg-pass-bg p-6">
      <p className="flex items-center gap-2 font-bold text-pass">
        <Icon>
          <circle cx="7.5" cy="15.5" r="4.5" />
          <path d="M10.7 12.3 21 2M17 6l3 3M14 9l2 2" />
        </Icon>
        {t('title')}
      </p>
      <p className="mt-3 text-small text-fg-muted">{t('body')}</p>
      <Hash label={t('hash')} hash={signature.payloadHash} />
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className={`${SECONDARY_BUTTON} mt-5 h-10 bg-card`}>
          {t('publicKey')}
          <Icon className="size-3.5">
            <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
          </Icon>
        </a>
      )}
    </aside>
  );
}

/** Cabeçalho de Revogado (estado 21), Expirado (22) e Assinatura inválida (23). */
function StatusCard({ verification }: { verification: Verification }) {
  const t = useTranslations('Verify');
  const format = useFormatter();
  const { status, signature } = verification;

  return (
    <section className={`rounded-card border bg-card p-8 ${CARD_BORDER[status]}`}>
      <StatusBadge status={status} />
      <Identity verification={verification} />
      {status === 'REVOKED' && (
        <>
          <p className="mt-5 text-small text-fg-muted">
            {t('revoked.lead', {
              date: verification.revokedAt ? format.dateTime(new Date(verification.revokedAt), DATE) : '—',
            })}
          </p>
          <Facts verification={verification} />
          {signature.valid && <Note title={t('revoked.noteTitle')} body={t('revoked.noteBody')} />}
          <Hash label={t('signature.hash')} hash={signature.payloadHash} />
        </>
      )}
      {status === 'EXPIRED' && (
        <>
          <p className="mt-5 text-small text-fg-muted">
            {t('expired.lead', { date: format.dateTime(new Date(verification.expiresAt), DATE) })}
          </p>
          <Facts verification={verification} />
          {verification.evidence && <Note title={t('expired.note')} />}
          <Hash label={t('signature.hash')} hash={signature.payloadHash} />
        </>
      )}
      {status === 'INVALID_SIGNATURE' && (
        <>
          <p className="mt-5 text-small text-fg-muted">{t('invalid.lead')}</p>
          <Note title={t('invalid.warningTitle')} body={t('invalid.warningBody')} danger />
          <Hash label={t('invalid.hash')} hash={signature.payloadHash} />
        </>
      )}
    </section>
  );
}

function ScoreLine({ label, value }: { label: string; value: string | number }) {
  return (
    <li className="flex items-baseline justify-between gap-4 text-small">
      <span className="text-fg-muted">{label}</span>
      <span className="font-bold">{value}</span>
    </li>
  );
}

function ScoreCard({ title, weight, score, children }: { title: string; weight: number; score: number; children: ReactNode }) {
  const t = useTranslations('Verify.scores');
  return (
    <section className={CARD}>
      <div className="flex items-baseline justify-between">
        <h3 className="font-bold">{title}</h3>
        <span className="text-caption text-fg-subtle">{t('weight', { percent: Math.round(weight * PERCENT) })}</span>
      </div>
      <p className="mt-3 font-title text-title-1 leading-none font-bold">{score}</p>
      <ul className="mt-6 flex flex-col gap-3">{children}</ul>
    </section>
  );
}

/** Nota de cada etapa (VER-06); da teoria, só a nota e o número de acertos, nunca as questões (VER-10). */
function Scores({ evidence }: { evidence: Evidence }) {
  const t = useTranslations('Verify.scores');
  const { theory, challenge, defense } = evidence;
  const stepsPassed = challenge.steps.filter((step) => step.passed === step.total).length;

  return (
    <section>
      <h2 className="font-title text-title-3 font-bold">{t('title')}</h2>
      <div className="mt-4 grid gap-6 md:grid-cols-3">
        <ScoreCard title={t('theory')} weight={theory.weight} score={theory.score}>
          <ScoreLine label={t('correct')} value={t('outOf', { score: theory.correctCount, max: theory.total })} />
          <li className="text-caption text-fg-subtle">{t('theoryNote')}</li>
        </ScoreCard>
        <ScoreCard title={t('challenge')} weight={challenge.weight} score={challenge.score}>
          {/* SPEC_DEVIATION: o design mostra "60 de 60", mas o contrato não traz o máximo da parte de testes. */}
          <ScoreLine label={t('tests', { passed: stepsPassed, total: challenge.steps.length })} value={challenge.testsScore} />
          <ScoreLine label={t('review')} value={t('outOf', { score: challenge.reviewScore, max: challenge.review.maxScore })} />
        </ScoreCard>
        <ScoreCard title={t('defense')} weight={defense.weight} score={defense.score}>
          {defense.evaluation.criteria.map((criterion) => (
            <ScoreLine key={criterion.id} label={criterion.label} value={t('outOf', { score: criterion.score, max: criterion.maxScore })} />
          ))}
        </ScoreCard>
      </div>
    </section>
  );
}

function Criteria({ summary, items }: { summary: string; items: { id: string; label: string; score: number; maxScore: number; justification: string }[] }) {
  const t = useTranslations('Verify.scores');
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-small font-semibold text-lilac">{summary}</summary>
      <ul className="mt-3 flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id} className="text-small">
            <p className="flex justify-between gap-4 font-bold">
              <span>{item.label}</span>
              <span>{t('outOf', { score: item.score, max: item.maxScore })}</span>
            </p>
            <p className="mt-1 text-fg-muted">{item.justification}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Repositório, SHA final (VER-05), testes por etapa sem o código (VER-07) e a revisão da IA (VER-06). */
function Challenge({ challenge }: { challenge: Evidence['challenge'] }) {
  const t = useTranslations('Verify.challenge');
  const repoHref = safeHref(challenge.repoUrl);
  const repoLabel = challenge.repoUrl.replace(HTTP_URL, '');

  return (
    <section className={CARD}>
      <h2 className="font-title text-title-3 font-bold">{t('title')}</h2>
      <dl className="mt-4 flex flex-wrap gap-x-12 gap-y-3">
        <div>
          <dt className="text-caption text-fg-subtle">{t('repo')}</dt>
          <dd className="mt-1 font-mono text-code">
            {repoHref ? (
              <a href={repoHref} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {repoLabel}
              </a>
            ) : (
              repoLabel
            )}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-fg-subtle">{t('sha')}</dt>
          <dd className="mt-1 font-mono text-code break-all">{challenge.finalSha}</dd>
        </div>
      </dl>
      <p className="mt-3 text-caption text-fg-subtle">{t('repoNote')}</p>
      <ul className="mt-5 grid gap-3 md:grid-cols-3">
        {challenge.steps.map((step) => {
          const ok = step.passed === step.total;
          return (
            <li key={step.number} className="rounded-option border border-card-border bg-option px-4 py-3 text-small">
              <details>
                <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
                  <Icon className={`size-4 ${ok ? 'text-pass' : 'text-fail'}`}>{ok ? STATUS_ICON.VALID : STATUS_ICON.REVOKED}</Icon>
                  <span className="flex-1">{t('step', { number: step.number, title: step.title })}</span>
                  <span className={`font-bold ${ok ? 'text-pass' : 'text-fail'}`}>
                    {t('stepTests', { passed: step.passed, total: step.total })}
                  </span>
                </summary>
                <ul className="mt-3 flex flex-col gap-1 font-mono text-caption">
                  {step.tests.map((test) => (
                    <li key={test.name} className="flex justify-between gap-3">
                      <span className="break-all">{test.name}</span>
                      <span className={test.passed ? 'text-pass' : 'text-fail'}>
                        {test.passed ? t('testPassed') : t('testFailed')}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      <div className="mt-5 rounded-option bg-info px-5 py-4">
        <p className="text-small font-bold text-lilac">{t('review')}</p>
        <p className="mt-2 text-small text-info-fg">{challenge.review.summary}</p>
        <Criteria summary={t('reviewCriteria')} items={challenge.review.criteria} />
      </div>
    </section>
  );
}

/** Perguntas, respostas e justificativa da IA (VER-08), com a justificativa por critério (VER-06). */
function Defense({ defense }: { defense: Evidence['defense'] }) {
  const t = useTranslations('Verify.defense');
  return (
    <section className={CARD}>
      <h2 className="font-title text-title-3 font-bold">{t('title')}</h2>
      <p className="mt-2 text-small text-fg-muted">{t('lead')}</p>
      <ul className="mt-5 grid gap-4 md:grid-cols-2">
        {defense.turns.map((turn) => (
          <li key={turn.index} className="flex flex-col rounded-option border border-card-border bg-option p-5">
            <p className="w-fit rounded-full bg-chip px-3 py-1 text-caption font-bold">{t('question', { index: turn.index })}</p>
            <p className="mt-3 font-bold">{turn.question}</p>
            <blockquote className="mt-3 border-l-2 border-card-border pl-4 text-small text-fg-muted">{turn.answer}</blockquote>
            <div className="mt-4 rounded-option bg-pass-bg px-4 py-3 text-small">
              <p className="font-bold text-pass">{t('assessment')}</p>
              <p className="mt-1">{turn.assessment}</p>
            </div>
          </li>
        ))}
      </ul>
      <Criteria summary={t('criteria')} items={defense.evaluation.criteria} />
    </section>
  );
}

function numberData(event: TimelineEvent, key: string): number | undefined {
  const value = event.data?.[key];
  return typeof value === 'number' ? value : undefined;
}

function stringData(event: TimelineEvent, key: string): string | undefined {
  const value = event.data?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** O desafio tem sempre 3 etapas (CHAL-18). */
const CHALLENGE_STEPS = 3;

/** Motivos de encerramento que o contrato publica em `CHALLENGE_CLOSED.data.reason`. */
const CLOSED_REASONS = ['FINISHED', 'DEADLINE'] as const;

/**
 * Detalhes do `CHALLENGE_CLOSED` (`reason`, `stepsDone`, `finalSha`), só os que o contrato publica e só com valor
 * do tipo esperado: o que faltar ou vier fora do contrato não aparece.
 */
function closedDetails(event: TimelineEvent, t: ReturnType<typeof useTranslations<'Verify.timeline'>>): string[] {
  const reason = CLOSED_REASONS.find((value) => value === stringData(event, 'reason'));
  const stepsDone = numberData(event, 'stepsDone');
  const finalSha = stringData(event, 'finalSha');
  return [
    reason ? t(`closedReason.${reason}`) : null,
    stepsDone !== undefined ? t('closedSteps', { done: stepsDone, total: CHALLENGE_STEPS }) : null,
    finalSha ? t('closedSha', { sha: finalSha.slice(0, SHORT_SHA) }) : null,
  ].filter((part): part is string => part !== null);
}

/** Linha do tempo com os horários do servidor (VER-09). */
function Timeline({ timeline, track }: { timeline: Evidence['timeline']; track: Verification['track'] }) {
  const t = useTranslations('Verify.timeline');
  const tTrack = useTranslations('Verify.tracks');
  const format = useFormatter();

  return (
    <section className={CARD}>
      <h2 className="font-title text-title-3 font-bold">{t('title')}</h2>
      <p className="mt-2 text-small text-fg-muted">{t('lead')}</p>
      <ol className="mt-5 flex flex-col gap-3">
        {timeline.map((event) => {
          const details = event.kind === 'CHALLENGE_CLOSED' ? closedDetails(event, t) : [];
          return (
            <li key={`${event.kind}-${event.at}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${event.kind === 'CERT_ISSUED' ? 'bg-pass' : 'bg-purple'}`} />
              <time dateTime={event.at} className="shrink-0 text-fg-subtle sm:w-44">
                {format.dateTime(new Date(event.at), DATE_TIME)}
              </time>
              {/* No celular o evento desce para a linha de baixo, alinhado com a data. */}
              <span className="basis-full pl-6 sm:basis-auto sm:pl-0">
                {t(event.kind, {
                  track: tTrack(track),
                  score: numberData(event, 'score') ?? '—',
                  step: numberData(event, 'step') ?? '—',
                  sha: stringData(event, 'sha')?.slice(0, SHORT_SHA) ?? '—',
                })}
                {details.length > 0 ? (
                  <span className="block text-caption text-fg-muted">{details.join(' · ')}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function EvidenceSections({ verification }: { verification: Verification }) {
  const t = useTranslations('Verify');
  const { evidence } = verification;
  if (!SHOWS_EVIDENCE[verification.status]) {
    return null;
  }
  // A API manda `evidence: null` também com Válido e Expirado quando a tentativa aprovada tem dados incompletos.
  if (!evidence) {
    return <Note title={t('evidenceUnavailable')} />;
  }
  return (
    <>
      <Scores evidence={evidence} />
      <Challenge challenge={evidence.challenge} />
      <Defense defense={evidence.defense} />
      <Timeline timeline={evidence.timeline} track={verification.track} />
    </>
  );
}

/** Verificação pública: Válido (tela 10), Revogado (21), Expirado (22) e Assinatura inválida (23). */
export function VerificationView({ verification }: { verification: Verification }) {
  const wide = SHOWS_EVIDENCE[verification.status] && verification.evidence !== null;

  return (
    <main className={`mx-auto flex max-w-full flex-col gap-10 px-6 pt-8 pb-16 ${wide ? 'w-[75rem]' : 'w-[55rem] pt-14'}`}>
      {verification.status === 'VALID' ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <section className={CARD}>
            <StatusBadge status="VALID" />
            <Identity verification={verification} />
            <Facts verification={verification} />
          </section>
          <SignaturePanel signature={verification.signature} />
        </div>
      ) : (
        <StatusCard verification={verification} />
      )}
      <EvidenceSections verification={verification} />
    </main>
  );
}
