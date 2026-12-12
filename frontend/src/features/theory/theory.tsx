'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';
import { notifyError } from '@/lib/notify';
import { QuestionView } from './question-view';
import { ResultView } from './result-view';

type TheoryState = Schemas['TheoryState'];

const DASHBOARD_HREF = '/dashboard';

/**
 * Carrega o estado da teoria e escolhe a tela pelo que a API devolve (THEO-02..06, THEO-10).
 * O tempo e a ordem das questões são do servidor: o web só mostra e envia a resposta.
 */
export function Theory() {
  const t = useTranslations('Theory');
  const router = useRouter();
  const [state, setState] = useState<TheoryState | null>(null);
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [pending, setPending] = useState(false);
  // O StrictMode (dev) monta o efeito duas vezes; a ref sobrevive e evita repetir a carga e o POST de início.
  const loadedOnMount = useRef(false);

  const start = useCallback(async (): Promise<boolean> => {
    try {
      const { data, response } = await browserApi().POST('/v1/attempts/current/theory/start');
      if (data) {
        setState(data);
        return true;
      }
      if (response.status === 404 || response.status === 409) {
        router.replace(DASHBOARD_HREF);
        return true;
      }
      if (response.status === 503) {
        // Trilha sem questões suficientes: tentar de novo só resolve depois que o conteúdo for publicado.
        setUnavailable(true);
        return true;
      }
    } catch {
      // cai no retorno abaixo
    }
    return false;
  }, [router]);

  const load = useCallback(async () => {
    setFailed(false);
    setUnavailable(false);
    try {
      const { data, response } = await browserApi().GET('/v1/attempts/current/theory');
      if (response.status === 404) {
        router.replace(DASHBOARD_HREF);
        return;
      }
      if (!data) {
        setFailed(true);
        return;
      }
      if (data.status === 'NOT_STARTED') {
        if (!(await start())) {
          setFailed(true);
        }
        return;
      }
      setState(data);
    } catch {
      setFailed(true);
    }
  }, [router, start]);

  useEffect(() => {
    if (loadedOnMount.current) {
      return;
    }
    loadedOnMount.current = true;
    void load();
  }, [load]);

  async function run(action: () => Promise<boolean>) {
    if (pending) {
      return;
    }
    setPending(true);
    try {
      if (!(await action())) {
        notifyError(t('actionError'));
      }
    } finally {
      setPending(false);
    }
  }

  const answer = (optionId: string) =>
    run(async () => {
      const question = state?.current;
      if (!question) {
        return false;
      }
      try {
        const { data, error } = await browserApi().POST('/v1/attempts/current/theory/answer', {
          body: { questionIndex: question.index, optionId },
        });
        if (data) {
          setState(data);
          return true;
        }
        if (error?.code === 'QUESTION_INDEX_MISMATCH') {
          // A questão expirou antes da resposta chegar: o servidor já tem a seguinte.
          await load();
          return true;
        }
        if (error?.code === 'ATTEMPT_PAUSED') {
          router.replace(DASHBOARD_HREF);
          return true;
        }
      } catch {
        // cai no retorno abaixo
      }
      return false;
    });

  const redo = () => run(start);

  if (unavailable) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4 text-small text-fail">
        {t('unavailable')}
        <div className="flex gap-3">
          <Link
            href={DASHBOARD_HREF}
            className="rounded-control bg-purple px-4 py-2 font-semibold text-fg hover:opacity-90"
          >
            {t('backToDashboard')}
          </Link>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-control border border-card-border px-4 py-2 font-semibold text-fg hover:bg-option"
          >
            {t('retry')}
          </button>
        </div>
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

  if (state.status === 'IN_PROGRESS' && state.current) {
    return (
      <QuestionView
        // O prazo só vale para o estado em que veio: um novo estado reinicia a contagem.
        key={`${state.current.index}-${state.serverTime}`}
        state={state}
        question={state.current}
        pending={pending}
        onAnswer={(optionId) => void answer(optionId)}
        onExpire={() => void load()}
      />
    );
  }

  if (state.result) {
    return (
      <ResultView
        state={state}
        result={state.result}
        pending={pending}
        onRedo={() => void redo()}
      />
    );
  }

  // `NOT_STARTED` já virou início acima; qualquer outro estado sem questão nem resultado é inesperado.
  return (
    <p role="status" className="text-small text-fg-muted">
      {t('loading')}
    </p>
  );
}
