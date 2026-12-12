'use client';

import { useTranslations } from 'next-intl';
import { PausedNotice } from '@/components/paused-notice';
import type { Schemas } from '@/lib/api/client';
import { CARD } from './styles';

type ChallengeState = Schemas['ChallengeState'];

/** O desafio tem sempre 3 etapas, 20 pontos de testes cada (CHAL-18, `testsScore` até 60 no contrato). */
export const TOTAL_STEPS = 3;
export const MAX_TESTS_SCORE = 60;

/** Desafio encerrado enquanto a análise do código roda (CHAL-17). */
export function ClosedView({ state }: { state: ChallengeState }) {
  const t = useTranslations('Challenge.closed');
  const closed = state.closed;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p className="text-small text-fg-muted">{t('eyebrow')}</p>
        <h1 className="mt-1 font-title text-title-2 leading-tight font-bold">{t('title')}</h1>
      </header>

      <section className={`${CARD} max-w-2xl`}>
        {closed ? (
          <ul className="flex flex-col gap-2 text-small">
            <li className="text-fg-muted">{t(`reason.${closed.reason}`)}</li>
            <li>{t('stepsDone', { done: closed.stepsDone, total: TOTAL_STEPS })}</li>
            <li>{t('testsScore', { score: closed.testsScore, max: MAX_TESTS_SCORE })}</li>
          </ul>
        ) : null}
        {state.paused ? (
          // Análise pausada (ATT-10): ninguém vai concluí-la até a retomada, então não há "analisando" nem consulta.
          <div className="mt-5 border-t border-line pt-5">
            <PausedNotice frozenRemainingSeconds={state.paused.frozenRemainingSeconds} />
          </div>
        ) : (
          <p role="status" className="mt-5 border-t border-line pt-5 text-small text-fg-muted">
            {t('analyzing')}
          </p>
        )}
      </section>
    </div>
  );
}
