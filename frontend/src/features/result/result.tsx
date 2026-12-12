'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';
import { attemptRoute } from '@/lib/attempt-route';
import { ResultView } from './result-view';

type ResultState = Schemas['ResultState'];

/** De quanto em quanto tempo a tela consulta o resultado enquanto ele não sai (`PENDING`). */
export const RESULT_POLL_MS = 3000;

const DASHBOARD_HREF = '/dashboard';
const RESULT_HREF = '/attempt/result';

/**
 * Para onde levar a pessoa quando o resultado ainda não existe. `PENDING` vale em qualquer etapa: só em
 * `EVALUATING` o resultado final está sendo calculado (RES-01), e nos demais estados a tentativa está noutra tela
 * (a etapa de origem, em `PAUSED`). `null` = ficar aqui e esperar o cálculo.
 */
function pendingTarget(state: ResultState): string | null {
  if (state.status !== 'PENDING' || state.attemptStatus === 'EVALUATING') {
    return null;
  }
  const target = attemptRoute(state.attemptStatus, state.pausedFrom);
  // Pausada durante a avaliação cai na defesa, que mostra a pausa; em `APPROVED`/`FAILED` o resultado já existe.
  return target === RESULT_HREF ? null : target;
}

/**
 * Resultado consolidado da tentativa (RES-04): aprovado ou reprovado, com a nota de cada etapa.
 * As notas, os pesos e a carência são da API; o web só mostra.
 */
export function Result() {
  const t = useTranslations('Result');
  const router = useRouter();
  const [state, setState] = useState<ResultState | null>(null);
  const [failed, setFailed] = useState(false);
  // 500 `DATA_CORRUPTED`: dado gravado em formato inválido. Tentar de novo não resolve, então não há botão.
  const [corrupted, setCorrupted] = useState(false);
  const [polls, setPolls] = useState(0);
  // Só a consulta mais recente muda a tela, ou uma resposta velha desfaz um estado novo.
  const latestLoad = useRef(0);

  const load = useCallback(
    async (background = false) => {
      const id = ++latestLoad.current;
      if (!background) {
        setFailed(false);
        setCorrupted(false);
      }
      try {
        const { data, error, response } = await browserApi().GET('/v1/attempts/current/result');
        if (id !== latestLoad.current) {
          return;
        }
        // Sem tentativa ativa nem encerrada (404), o dashboard mostra a situação.
        if (response.status === 404) {
          router.replace(DASHBOARD_HREF);
          return;
        }
        if (response.status === 500 && error?.code === 'DATA_CORRUPTED') {
          setCorrupted(true);
          return;
        }
        if (data) {
          setState(data);
          return;
        }
      } catch {
        // cai abaixo
      }
      if (!background && id === latestLoad.current) {
        setFailed(true);
      }
    },
    [router],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial dos dados da tela
    void load();
  }, [load]);

  // Aprovada sem certificado: a emissão é um job à parte (CERT-01), então a tela segue consultando até ele sair.
  const target = state ? pendingTarget(state) : null;
  const pending =
    (state?.status === 'PENDING' && target === null) || (state?.status === 'APPROVED' && state.certificate === null);
  useEffect(() => {
    if (target) {
      router.replace(target);
    }
  }, [target, router]);

  useEffect(() => {
    if (!pending) {
      return;
    }
    const timer = setTimeout(() => {
      void load(true).finally(() => setPolls((count) => count + 1));
    }, RESULT_POLL_MS);
    return () => clearTimeout(timer);
  }, [pending, state, polls, load]);

  if (corrupted) {
    return (
      <div role="alert" className="max-w-2xl rounded-card border border-fail-border bg-fail-bg p-5 text-small">
        <p className="font-bold text-fail">{t('corrupted.title')}</p>
        <p className="mt-1 text-fg-muted">{t('corrupted.body')}</p>
      </div>
    );
  }

  if (failed) {
    return (
      <div role="alert" className="flex items-center gap-4 text-small text-fail">
        {t('loadError')}
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-control border border-card-border px-4 py-2 font-semibold text-fg hover:bg-option"
        >
          {t('retry')}
        </button>
      </div>
    );
  }

  if (!state) {
    return (
      <p role="status" className="text-small text-fg-muted">
        {t('loading')}
      </p>
    );
  }

  if (target) {
    // A caminho da etapa em que a tentativa está: nada de "calculando".
    return (
      <p role="status" className="text-small text-fg-muted">
        {t('loading')}
      </p>
    );
  }

  if (state.status === 'PENDING') {
    return (
      <p role="status" className="text-small text-fg-muted">
        {t('pending')}
      </p>
    );
  }

  return <ResultView state={state} />;
}
