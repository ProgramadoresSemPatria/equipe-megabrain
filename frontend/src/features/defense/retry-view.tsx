'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { RedoIcon, WarningIcon } from '@/components/icons';
import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/features/challenge/styles';
import type { Schemas } from '@/lib/api/client';

type DefenseState = Schemas['DefenseState'];

/** Nota mínima da defesa (DEF-11); o `DefenseState` não a devolve. */
const PASSING_SCORE = 60;

const DASHBOARD_HREF = '/dashboard';

const RING_RADIUS = 52;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

interface RetryViewProps {
  state: DefenseState;
  pending: boolean;
  onRedo: () => void;
}

/**
 * Primeira defesa reprovada (ATT-06, DEF-12, DEF-14): mostra a nota, as tentativas e o prazo
 * da nova janela, e deixa refazer. A nota pode faltar quando a reprovação foi por não iniciar
 * a defesa no prazo (DEF-02, `missedStartDeadline`): aí o título diz que o prazo para começar foi perdido, em vez
 * de falar em nota. O prazo da nova janela só aparece se ainda estiver à frente do relógio do servidor.
 */
export function RetryView({ state, pending, onRedo }: RetryViewProps) {
  const t = useTranslations('Defense.redo');
  const format = useFormatter();

  const score = state.result?.score ?? null;
  const missedStart = state.result === null && state.missedStartDeadline;
  const values = { min: PASSING_SCORE };
  const deadlineOpen =
    Boolean(state.startDeadlineAt) &&
    new Date(state.startDeadlineAt).getTime() > new Date(state.serverTime).getTime();
  const deadline = deadlineOpen
    ? format.dateTime(new Date(state.startDeadlineAt), { dateStyle: 'long', timeStyle: 'short' })
    : null;

  return (
    <div className="flex flex-col gap-6">
      <section className={`${CARD} flex flex-wrap items-center gap-8`}>
        {score !== null ? (
          <div className="relative size-44 shrink-0">
            <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true" focusable="false">
              <circle cx="60" cy="60" r={RING_RADIUS} fill="none" strokeWidth="10" className="stroke-line" />
              <circle
                cx="60"
                cy="60"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={RING_LENGTH}
                strokeDashoffset={RING_LENGTH * (1 - score / 100)}
                className="stroke-warn"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-title text-title-1 leading-none font-bold">{score}</span>
              <span className="mt-1 text-caption text-fg-subtle">{t('scoreOf')}</span>
            </div>
          </div>
        ) : null}

        <div className="min-w-0 flex-1 basis-60">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full whitespace-nowrap bg-warn-bg px-3 text-caption font-bold text-warn">
            <WarningIcon />
            {missedStart ? t('badgeMissedStart') : t('badge')}
          </span>
          <h2 className="mt-3 font-title text-title-2 leading-tight font-bold">
            {score !== null
              ? t('headline', { ...values, score })
              : missedStart
                ? t('headlineMissedStart')
                : t('headlineNoScore', values)}
          </h2>
          <p className="mt-3 max-w-prose text-small text-fg-muted">{t('body', values)}</p>
          {deadline ? <p className="mt-2 max-w-prose text-small text-fg-muted">{t('deadline', { deadline })}</p> : null}

          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={onRedo} disabled={pending} className={PRIMARY_BUTTON}>
              {t('begin')}
              <RedoIcon />
            </button>
            <Link href={DASHBOARD_HREF} className={SECONDARY_BUTTON}>
              {t('toDashboard')}
            </Link>
          </div>
        </div>
      </section>

      <dl className="grid gap-4 md:grid-cols-2">
        <Stat
          label={t('stats.tries')}
          value={t('stats.triesValue', { tryNumber: Math.max(1, state.tryNumber), maxTries: state.maxTries })}
        />
        <Stat label={t('stats.minimum')} value={String(PASSING_SCORE)} />
      </dl>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-card-border bg-card p-6">
      <dt className="text-small text-fg-muted">{label}</dt>
      <dd className="mt-2 font-title text-title-3 font-bold">{value}</dd>
    </div>
  );
}
