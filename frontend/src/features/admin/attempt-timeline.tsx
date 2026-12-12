import { useFormatter, useTranslations } from 'next-intl';
import type { Schemas } from '@/lib/api/client';

type TimelineEvent = Schemas['AdminAttemptDetail']['timeline'][number];

const SHORT_SHA = 7;
const DATE_TIME = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' } as const;

function numberData(event: TimelineEvent, key: string) {
  const value = event.data?.[key];
  return typeof value === 'number' ? value : undefined;
}

function stringData(event: TimelineEvent, key: string) {
  const value = event.data?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** Linha do tempo da tentativa com os horários do servidor; os textos dos eventos são os da verificação pública. */
export function AttemptTimeline({ timeline, track }: { timeline: TimelineEvent[]; track: string }) {
  const t = useTranslations('Admin.timeline');
  const tEvents = useTranslations('Verify.timeline');
  const format = useFormatter();

  return (
    <section aria-labelledby="timeline-title" className="rounded-card border border-card-border bg-card p-6">
      <h2 id="timeline-title" className="font-title text-title-3 font-bold">
        {t('title')}
      </h2>
      {timeline.length === 0 ? (
        <p className="mt-4 text-small text-fg-muted">{t('empty')}</p>
      ) : (
        <ol className="mt-4 flex flex-col gap-3">
          {timeline.map((event) => (
            <li key={`${event.kind}-${event.at}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full ${event.kind === 'CERT_ISSUED' ? 'bg-pass' : 'bg-purple'}`}
              />
              <time dateTime={event.at} className="shrink-0 text-fg-subtle sm:w-44">
                {format.dateTime(new Date(event.at), DATE_TIME)}
              </time>
              <span className="basis-full pl-6 sm:basis-auto sm:pl-0">
                {tEvents(event.kind, {
                  track,
                  score: numberData(event, 'score') ?? '—',
                  step: numberData(event, 'step') ?? '—',
                  sha: stringData(event, 'sha')?.slice(0, SHORT_SHA) ?? '—',
                })}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
