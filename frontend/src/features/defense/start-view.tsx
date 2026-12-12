'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { CARD, PRIMARY_BUTTON } from '@/features/challenge/styles';
import { useCountdown } from '@/features/dashboard/use-countdown';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';

type DefenseState = Schemas['DefenseState'];

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

interface StartViewProps {
  state: DefenseState;
  pending: boolean;
  onStart: () => void;
}

/** Segundos por resposta vindos de `config.timing` (muda no modo demo); `null` se a config não responde. */
function useAnswerSeconds(): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    browserApi()
      .GET('/v1/config')
      .then(({ data }) => {
        const value = data?.timing?.defenseAnswerSeconds;
        if (active && typeof value === 'number') {
          setSeconds(value);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return seconds;
}

/** Defesa liberada, ainda não iniciada: prazo de 24 h para começar (DEF-01, DEF-02). */
export function StartView({ state, pending, onStart }: StartViewProps) {
  const t = useTranslations('Defense.start');
  const format = useFormatter();
  const remaining = useCountdown(state.startDeadlineAt, state.serverTime) ?? 0;
  const answerSeconds = useAnswerSeconds();

  const hours = Math.floor(remaining / SECONDS_PER_HOUR);
  const minutes = Math.floor((remaining % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const deadline = format.dateTime(new Date(state.startDeadlineAt), { dateStyle: 'long', timeStyle: 'short' });

  const timeRule =
    answerSeconds === null
      ? t('rules.timeGeneric')
      : answerSeconds % SECONDS_PER_MINUTE === 0
        ? t('rules.time', { minutes: answerSeconds / SECONDS_PER_MINUTE })
        : t('rules.timeSeconds', { seconds: answerSeconds });
  // `AWAITING_START` é sempre a 1ª defesa (`tryNumber = 0`); a 2ª janela abre em `RETRY_AVAILABLE`, que tem tela própria.
  const rules = [
    t('rules.questions', { total: state.totalQuestions }),
    timeRule,
    t('rules.paste'),
    t('rules.content'),
    t('rules.retry'),
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <section className={CARD}>
        <span className="inline-flex h-7 items-center rounded-full bg-pass-bg px-3 text-caption font-bold text-pass">
          {t('badge')}
        </span>
        <h2 className="mt-4 font-title text-title-2 leading-tight font-bold">{t('title')}</h2>
        <p className="mt-3 text-small text-fg-muted">{t('intro', { deadline })}</p>
        <ul className="mt-5 flex flex-col gap-3 border-t border-line pt-5 text-small">
          {rules.map((rule) => (
            <li key={rule} className="flex gap-3">
              <span aria-hidden="true" className="text-purple">
                ✓
              </span>
              {rule}
            </li>
          ))}
        </ul>
        <button type="button" onClick={onStart} disabled={pending} className={`${PRIMARY_BUTTON} mt-6`}>
          {t('begin')} →
        </button>
      </section>

      <aside className={`${CARD} self-start`}>
        <h2 className="text-caption font-bold tracking-wide text-fg-subtle uppercase">{t('deadline.label')}</h2>
        <p role="timer" className="mt-3 font-title text-title-1 font-bold text-warn tabular-nums">
          {hours > 0 ? t('deadline.hours', { hours, minutes }) : t('deadline.minutesOnly', { minutes })}
        </p>
        <p className="mt-4 text-caption text-fg-muted">{t('deadline.note')}</p>
      </aside>
    </div>
  );
}
