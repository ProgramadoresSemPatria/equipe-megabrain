import { useTranslations } from 'next-intl';
import { AppShell } from '@/components/app-shell';
import { Dashboard } from '@/features/dashboard/dashboard';
import { type GithubReturn, type GithubReturnParams, parseGithubReturn } from '@/lib/github';

type DashboardPageProps = {
  searchParams: Promise<GithubReturnParams>;
};

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  return <DashboardScreen github={parseGithubReturn(await searchParams)} />;
}

function DashboardScreen({ github }: { github?: GithubReturn }) {
  const t = useTranslations('Dashboard');

  return (
    <AppShell>
      <h1 className="mb-6 font-title text-title-2 leading-tight font-bold">{t('title')}</h1>
      <Dashboard github={github} />
    </AppShell>
  );
}
