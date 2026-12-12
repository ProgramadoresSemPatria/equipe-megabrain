'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useMe } from '@/hooks/use-me';
import { Logo } from './logo';
import { ShellFrame } from './shell-frame';

const ATTEMPTS_HREF = '/admin';

const DASHBOARD_HREF = '/dashboard';

/**
 * Moldura do painel admin (design/exports/13-estados-18): só Tentativas, os alertas ficam no detalhe.
 * O `role` do `/v1/me` decide se a moldura aparece: quem não é ADMIN não vê o selo nem o menu. É só
 * apresentação; a barreira real é o 403 da API (ADM-05), que as telas filhas continuam tratando.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations('Admin');
  const { me, failed, reload } = useMe();

  if (!me) {
    return (
      <main className="p-8">
        {failed ? (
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
        ) : (
          <p role="status" className="text-small text-fg-muted">
            {t('loading')}
          </p>
        )}
      </main>
    );
  }
  if (me.user.role !== 'ADMIN') {
    return (
      <main className="flex flex-col items-start gap-4 p-8">
        <p role="alert" className="text-small text-fail">
          {t('forbidden')}
        </p>
        <Link href={DASHBOARD_HREF} className="text-small font-semibold text-lilac hover:underline">
          {t('shell.backToDashboard')}
        </Link>
      </main>
    );
  }
  return <AdminFrame>{children}</AdminFrame>;
}

function AdminFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('Admin.shell');
  const pathname = usePathname();
  const current = pathname === ATTEMPTS_HREF || pathname.startsWith(`${ATTEMPTS_HREF}/`);

  return (
    <ShellFrame
      brand={
        <Link href={ATTEMPTS_HREF} className="flex items-center gap-2 px-2">
          <Logo className="text-title-3" />
          <span className="rounded-control bg-purple-tag px-2 py-0.5 text-caption font-semibold text-lilac-soft">
            {t('badge')}
          </span>
        </Link>
      }
      nav={
        <nav aria-label={t('navLabel')}>
          <p className="mb-2 px-3 text-caption font-semibold tracking-wider text-fg-subtle uppercase">
            {t('section')}
          </p>
          <ul className="flex flex-col gap-1">
            <li>
              <Link
                href={ATTEMPTS_HREF}
                aria-current={current ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-control px-3 py-2.5 text-small transition-colors ${
                  current
                    ? 'bg-purple-soft font-semibold text-fg'
                    : 'text-fg-muted hover:bg-option hover:text-fg'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
                </svg>
                {t('attempts')}
              </Link>
            </li>
          </ul>
        </nav>
      }
    >
      {children}
    </ShellFrame>
  );
}
