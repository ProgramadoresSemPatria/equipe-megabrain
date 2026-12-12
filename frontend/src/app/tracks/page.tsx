import { useTranslations } from 'next-intl';
import { AppShell } from '@/components/app-shell';
import { Tracks } from '@/features/tracks/tracks';
import { type GithubReturn, type GithubReturnParams, parseGithubReturn } from '@/lib/github';

type TracksPageProps = {
  searchParams: Promise<GithubReturnParams>;
};

export default async function TracksPage({ searchParams }: TracksPageProps) {
  return <TracksScreen github={parseGithubReturn(await searchParams)} />;
}

function TracksScreen({ github }: { github?: GithubReturn }) {
  const t = useTranslations('Tracks');

  return (
    <AppShell>
      <h1 className="font-title text-title-2 leading-tight font-bold">{t('title')}</h1>
      <p className="mt-3 mb-6 text-small text-fg-muted">{t('lead')}</p>
      <Tracks github={github} />
    </AppShell>
  );
}
