import { useFormatter, useTranslations } from 'next-intl';
import type { Schemas } from '@/lib/api/client';

type Detail = Schemas['AdminAttemptDetail'];

const STAGE_TRIES = ['theory', 'challenge', 'defense'] as const;
const MICROS_PER_USD = 1_000_000;
/** Só repositórios do GitHub por https viram link; qualquer outro valor aparece como texto. */
const GITHUB_REPO = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/;
const HTTPS_PREFIX = /^https:\/\//;

const DATE_TIME = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;

/** Dados de apoio do detalhe (ADM-02): ciclo, tentativas por etapa, repositório, custo de IA e carência. */
export function AttemptSummary({ data }: { data: Detail }) {
  const t = useTranslations('Admin.summary');
  const tStatus = useTranslations('Admin.status');
  const tScores = useTranslations('Admin.scores');
  const format = useFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), DATE_TIME);
  const cooldownUntil = data.user.cooldownUntil;
  const cooldownActive = cooldownUntil !== null && new Date(cooldownUntil) > new Date();
  const repo = data.repoUrl;

  return (
    <section aria-labelledby="summary-title" className="h-fit rounded-card border border-card-border bg-card p-6">
      <h2 id="summary-title" className="font-title text-title-3 font-bold">
        {t('title')}
      </h2>
      <dl className="mt-4 flex flex-col gap-3 text-small">
        <Row label={t('startedAt')}>{when(data.createdAt)}</Row>
        <Row label={t('endedAt')}>{data.endedAt ? when(data.endedAt) : t('inProgress')}</Row>
        {data.pausedFrom ? <Row label={t('pausedFrom')}>{tStatus(data.pausedFrom)}</Row> : null}
        <Row label={t('stageTries')}>
          <ul className="flex flex-col gap-0.5">
            {STAGE_TRIES.map((stage) => (
              <li key={stage}>
                {tScores(stage)}: {data.stageTries[stage]}
              </li>
            ))}
          </ul>
        </Row>
        {repo ? (
          <Row label={t('repo')}>
            {GITHUB_REPO.test(repo) ? (
              <a
                href={repo}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-code break-all hover:underline"
              >
                {repo.replace(HTTPS_PREFIX, '')}
              </a>
            ) : (
              <span className="font-mono text-code break-all">{repo}</span>
            )}
          </Row>
        ) : null}
        <Row label={t('llmCost')}>
          {format.number(data.llmCostUsdMicros / MICROS_PER_USD, {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: 2,
            maximumFractionDigits: 4,
          })}
        </Row>
        {cooldownActive && cooldownUntil ? <Row label={t('cooldownUntil')}>{when(cooldownUntil)}</Row> : null}
      </dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
