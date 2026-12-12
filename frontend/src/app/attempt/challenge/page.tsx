import { AppShell } from '@/components/app-shell';
import { Challenge } from '@/features/challenge/challenge';
import { type GithubReturnParams, parseGithubReturn } from '@/lib/github';

type ChallengePageProps = {
  searchParams: Promise<GithubReturnParams>;
};

export default async function ChallengePage({ searchParams }: ChallengePageProps) {
  return (
    <AppShell>
      <Challenge github={parseGithubReturn(await searchParams)} />
    </AppShell>
  );
}
