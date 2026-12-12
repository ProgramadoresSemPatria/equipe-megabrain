'use client';

import { useTranslations } from 'next-intl';
import { formatCountdown } from '@/features/dashboard/use-countdown';

/**
 * Aviso de tentativa pausada (ATT-09, ATT-10). O tempo congelado é estático: o relógio só volta a correr
 * quando a tentativa é retomada, então aqui não há `timer` nem contagem.
 */
export function PausedNotice({ frozenRemainingSeconds }: { frozenRemainingSeconds: number | null }) {
  const t = useTranslations('Paused');
  return (
    <div role="status" className="rounded-card border border-warn-border bg-warn-bg p-5">
      <p className="text-small font-bold text-warn">{t('title')}</p>
      <p className="mt-1 text-small text-fg-muted">{t('body')}</p>
      {frozenRemainingSeconds !== null ? (
        <p className="mt-3 text-small">
          {t('frozen')}{' '}
          <span className="font-mono font-bold tabular-nums">{formatCountdown(frozenRemainingSeconds)}</span>
        </p>
      ) : null}
      <p className="mt-3 text-caption text-fg-subtle">{t('notice')}</p>
    </div>
  );
}
