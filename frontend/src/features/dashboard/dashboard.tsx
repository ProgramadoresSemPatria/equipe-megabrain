'use client';

import { useTranslations } from 'next-intl';
import { useMe } from '@/hooks/use-me';
import { useGithubReturn } from '@/hooks/use-github-return';
import type { GithubReturn } from '@/lib/github';
import { DashboardView } from './dashboard-view';

/** Mostra o estado do candidato a partir do `/v1/me` (`useMe`). */
export function Dashboard({ github }: { github?: GithubReturn }) {
  const t = useTranslations('Dashboard');
  const { me, failed, reload } = useMe();
  useGithubReturn(github);

  function renderContent() {
    if (me) {
      return <DashboardView me={me} />;
    }
    if (failed) {
      return (
        <div role="alert" className="flex items-center gap-4 text-small text-fail">
          {t('loadError')}
          <button
            type="button"
            onClick={() => void reload()}
            className="rounded-control border border-card-border px-4 py-2 font-semibold text-fg hover:bg-option"
          >
            {t('retry')}
          </button>
        </div>
      );
    }
    return (
      <p role="status" className="text-small text-fg-muted">
        {t('loading')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {renderContent()}
    </div>
  );
}
