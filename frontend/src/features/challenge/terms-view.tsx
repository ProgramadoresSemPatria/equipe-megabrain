'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Schemas } from '@/lib/api/client';
import { githubConnectHref } from '@/lib/github';
import { CARD, PRIMARY_BUTTON } from './styles';

type ChallengeState = Schemas['ChallengeState'];

/** Depois do OAuth o callback devolve a pessoa ao desafio (`returnTo`), onde o aviso do resultado aparece. */
const GITHUB_CONNECT_HREF = githubConnectHref('/attempt/challenge');

const RULES = ['deadline', 'repo', 'steps', 'files', 'ai'] as const;

interface TermsViewProps {
  state: ChallengeState;
  pending: boolean;
  onStart: () => void;
}

/** Termo de publicidade e início do desafio; sem GitHub conectado o início fica bloqueado (CHAL-01, CHAL-02). */
export function TermsView({ state, pending, onStart }: TermsViewProps) {
  const t = useTranslations('Challenge.terms');
  const [accepted, setAccepted] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p className="text-small text-fg-muted">{t('eyebrow')}</p>
        <h1 className="mt-1 font-title text-title-2 leading-tight font-bold">{t('title')}</h1>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className={CARD}>
          <h2 className="font-title text-title-3 font-bold">{t('heading')}</h2>
          <p className="mt-2 text-small text-fg-muted">{t('intro')}</p>
          <ol className="mt-6 flex flex-col gap-5 border-t border-line pt-6">
            {RULES.map((rule, position) => (
              <li key={rule} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-control bg-chip text-caption font-bold"
                >
                  {position + 1}
                </span>
                <div>
                  <p className="text-small font-bold">{t(`rules.${rule}.title`)}</p>
                  <p className="text-small text-fg-muted">
                    {rule === 'repo' && state.githubLogin
                      ? t('rules.repo.detailWithLogin', { login: state.githubLogin })
                      : t(`rules.${rule}.detail`)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <aside className={`${CARD} flex flex-col gap-4 self-start`}>
          {state.githubLogin ? (
            <>
              <label className="flex cursor-pointer items-start gap-3 text-small">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(event) => setAccepted(event.target.checked)}
                  className="mt-1 size-4 accent-purple"
                />
                {t('accept')}
              </label>
              <button type="button" onClick={onStart} disabled={!accepted || pending} className={PRIMARY_BUTTON}>
                {t('start')}
                <span aria-hidden="true">→</span>
              </button>
              <p className="text-caption text-fg-subtle">{t('clockHint')}</p>
            </>
          ) : (
            <>
              <p className="text-small text-fg-muted">{t('githubRequired')}</p>
              <a href={GITHUB_CONNECT_HREF} className={PRIMARY_BUTTON}>
                {t('connectGithub')}
              </a>
            </>
          )}
          <div className="border-t border-line pt-4 text-caption text-fg-subtle">
            <p>{t('repoNote')}</p>
            <p className="mt-3">{t('scopesLabel')}</p>
            <code className="font-mono text-fg">public_repo, admin:repo_hook</code>
          </div>
        </aside>
      </div>
    </div>
  );
}
