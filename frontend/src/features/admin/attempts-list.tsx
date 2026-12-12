'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';
import { type AttemptFilters, parseFilters, STATUS_FILTERS, toApiQuery, toSearch, TRACK_FILTERS } from './filters';
import { StatusBadge } from './status-badge';

type Page = Schemas['AdminAttemptPage'];
type LoadState = 'loading' | 'ready' | 'forbidden' | 'failed';

const ADMIN_HREF = '/admin';

function chipClass(active: boolean) {
  return `h-10 rounded-full border px-3 sm:h-8 text-caption font-semibold transition-colors ${
    active
      ? 'border-purple bg-purple-soft text-lilac-soft'
      : 'border-card-border text-fg-muted hover:bg-option hover:text-fg'
  }`;
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** Lista as tentativas com filtros na URL (ADM-01); filtros e contagens são feitos pela API. */
export function AttemptsList() {
  const t = useTranslations('Admin');
  const format = useFormatter();
  const router = useRouter();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const [data, setData] = useState<Page | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const filters = parseFilters(new URLSearchParams(search));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga dos dados da tela
    setState('loading');
    browserApi()
      .GET('/v1/admin/attempts', { params: { query: toApiQuery(filters) } })
      .then(({ data: page, response }) => {
        if (cancelled) {
          return;
        }
        if (page) {
          setData(page);
          setState('ready');
        } else {
          // Não deixa a tabela de outros filtros ao lado do erro.
          setData(null);
          setState(response.status === 403 ? 'forbidden' : 'failed');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setState('failed');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [search, attempt]);

  const filters = parseFilters(new URLSearchParams(search));

  function go(next: AttemptFilters) {
    const query = toSearch(next);
    router.push(query ? `${ADMIN_HREF}?${query}` : ADMIN_HREF);
  }

  /** Mudar um filtro volta à primeira página. */
  function change(patch: Partial<AttemptFilters>) {
    go({ ...filters, ...patch, page: 1 });
  }

  if (state === 'forbidden') {
    return (
      <p role="alert" className="text-small text-fail">
        {t('forbidden')}
      </p>
    );
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label={t('filters.label')}
        className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-card border border-card-border bg-card px-5 py-4"
      >
        <div role="group" aria-label={t('filters.track')} className="flex flex-wrap items-center gap-2">
          <span className="text-caption text-fg-subtle">{t('filters.track')}</span>
          {TRACK_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filters.track.includes(value)}
              onClick={() => change({ track: toggle(filters.track, value) })}
              className={chipClass(filters.track.includes(value))}
            >
              {t(`tracks.${value}`)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t('filters.status')} className="flex flex-wrap items-center gap-2">
          <span className="text-caption text-fg-subtle">{t('filters.status')}</span>
          {STATUS_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filters.status.includes(value)}
              onClick={() => change({ status: toggle(filters.status, value) })}
              className={chipClass(filters.status.includes(value))}
            >
              {t(`filters.statuses.${value}`)}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={filters.hasSignals}
          onClick={() => change({ hasSignals: !filters.hasSignals })}
          className={chipClass(filters.hasSignals)}
        >
          {t('filters.hasSignals')}
        </button>
      </section>

      {state === 'failed' ? (
        <div role="alert" className="flex items-center gap-4 text-small text-fail">
          {t('loadError')}
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="rounded-control border border-card-border px-4 py-2 font-semibold text-fg hover:bg-option"
          >
            {t('retry')}
          </button>
        </div>
      ) : null}

      {data === null && state === 'loading' ? (
        <p role="status" className="text-small text-fg-muted">
          {t('loading')}
        </p>
      ) : null}

      {data !== null ? (
        <section
          aria-busy={state === 'loading'}
          className="rounded-card border border-card-border bg-card p-5"
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="font-title text-title-3 font-bold">{t('list.title')}</h2>
            <p className="text-caption text-fg-subtle">
              {t('list.count', { total: data.total, shown: data.items.length })}
            </p>
          </div>
          {data.items.length === 0 ? (
            <p className="py-6 text-small text-fg-muted">{t('list.empty')}</p>
          ) : (
            // No celular a tabela rola na horizontal dentro do card, em vez de estourar a página.
            <div className="-mx-1 overflow-x-auto px-1">
              <table className="w-full text-left text-small whitespace-nowrap">
                <caption className="sr-only">{t('list.caption')}</caption>
                <thead>
                  <tr className="text-caption text-fg-subtle">
                    <th scope="col" className="py-2 pr-4 font-normal">{t('list.candidate')}</th>
                    <th scope="col" className="py-2 pr-4 font-normal">{t('list.track')}</th>
                    <th scope="col" className="py-2 pr-4 font-normal">{t('list.status')}</th>
                    <th scope="col" className="py-2 pr-4 font-normal">{t('list.score')}</th>
                    <th scope="col" className="py-2 pr-4 font-normal">{t('list.signals')}</th>
                    <th scope="col" className="py-2 font-normal">{t('list.updated')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id} className="border-t border-line">
                      <td className="py-3.5 pr-4">
                        <Link
                          href={`${ADMIN_HREF}/attempts/${item.id}`}
                          className="font-bold hover:text-lilac-soft"
                        >
                          {item.user.name}
                        </Link>
                      </td>
                      <td className="py-3.5 pr-4 text-fg-muted">{t(`tracks.${item.track}`)}</td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="py-3.5 pr-4 text-fg-muted">{item.finalScore ?? '–'}</td>
                      <td
                        className={`py-3.5 pr-4 ${item.signalCount > 0 ? 'font-semibold text-warn' : 'text-fg-subtle'}`}
                      >
                        {item.signalCount > 0
                          ? t('list.signalCount', { count: item.signalCount })
                          : t('list.noSignals')}
                      </td>
                      <td className="py-3.5 text-fg-muted">
                        {format.dateTime(new Date(item.updatedAt), {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 ? (
            <nav aria-label={t('pagination.label')} className="mt-4 flex items-center justify-end gap-3 md:sticky md:bottom-0 md:border-t md:border-line md:bg-card md:py-3">
              <button
                type="button"
                disabled={filters.page <= 1}
                onClick={() => go({ ...filters, page: filters.page - 1 })}
                className="rounded-control border border-card-border px-4 py-2 text-small font-semibold hover:bg-option disabled:opacity-50"
              >
                {t('pagination.previous')}
              </button>
              <span className="text-caption text-fg-subtle">
                {t('pagination.position', { page: filters.page, total: totalPages })}
              </span>
              <button
                type="button"
                disabled={filters.page >= totalPages}
                onClick={() => go({ ...filters, page: filters.page + 1 })}
                className="rounded-control border border-card-border px-4 py-2 text-small font-semibold hover:bg-option disabled:opacity-50"
              >
                {t('pagination.next')}
              </button>
            </nav>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
