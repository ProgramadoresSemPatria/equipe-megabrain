'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PausedNotice } from '@/components/paused-notice';
import { CARD } from '@/features/challenge/styles';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';
import { notifyError } from '@/lib/notify';
import { InterviewView } from './interview-view';
import { RetryView } from './retry-view';
import { StartView } from './start-view';

type DefenseState = Schemas['DefenseState'];

/** De quanto em quanto tempo a tela consulta a defesa enquanto a IA gera pergunta ou avalia. */
export const DEFENSE_POLL_MS = 3000;

const DASHBOARD_HREF = '/dashboard';
const RESULT_HREF = '/attempt/result';

/**
 * Estados em que a defesa já tem desfecho: `PASSED` e `FAILED` seguem para o resultado. Em
 * `RETRY_AVAILABLE` a tentativa continua ativa (o dashboard traria de volta para cá), então a
 * própria tela oferece refazer a defesa (ATT-06, DEF-12).
 */
const FINISHED: ReadonlyArray<DefenseState['status']> = ['PASSED', 'FAILED'];

function EvaluatingView({ total }: { total: number }) {
  const t = useTranslations('Defense.evaluating');
  return (
    <section className={`${CARD} max-w-2xl`}>
      <h2 className="font-title text-title-2 leading-tight font-bold">{t('title')}</h2>
      <p className="mt-3 text-small text-fg-muted">{t('body', { total })}</p>
      <ul className="mt-5 flex flex-col gap-4 border-t border-line pt-5 text-small">
        <li className="flex items-center gap-3">
          <span aria-hidden="true" className="text-pass">
            ✓
          </span>
          {t('registered', { total })}
        </li>
        <li className="flex items-center gap-3">
          <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-purple border-t-transparent" />
          <span className="flex-1">{t('criteria')}</span>
          <span role="status" className="text-purple">
            {t('inProgress')}
          </span>
        </li>
        <li className="flex items-center gap-3 text-fg-subtle">
          <span aria-hidden="true" className="size-4 rounded-full border border-card-border" />
          {t('final')}
        </li>
      </ul>
    </section>
  );
}

/**
 * Defesa técnica com IA (DEF-01, DEF-03, DEF-05..07, DEF-13). O estado, a conversa e os prazos
 * são do servidor: o web só mostra, envia a resposta e consulta de novo quando algo muda.
 */
export function Defense() {
  const t = useTranslations('Defense');
  const router = useRouter();
  const [state, setState] = useState<DefenseState | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [polls, setPolls] = useState(0);
  // Só a consulta mais recente muda a tela, ou uma resposta velha desfaz um estado novo.
  const latestLoad = useRef(0);

  const load = useCallback(
    async (background = false) => {
      const id = ++latestLoad.current;
      if (!background) {
        setFailed(false);
      }
      try {
        const { data, response } = await browserApi().GET('/v1/attempts/current/defense');
        if (id !== latestLoad.current) {
          return;
        }
        // Sem tentativa ativa (404) ou com a etapa fora de vez (409), o dashboard mostra a situação.
        if (response.status === 404 || response.status === 409) {
          router.replace(DASHBOARD_HREF);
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

  // Pausada (ATT-09), a tela segue consultando: o admin retoma a tentativa e ela precisa continuar sozinha.
  const paused = state?.paused ?? null;
  const waiting =
    paused !== null ||
    state?.status === 'EVALUATING' ||
    (state?.status === 'IN_PROGRESS' && state.current === null);
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const timer = setTimeout(() => {
      void load(true).finally(() => setPolls((count) => count + 1));
    }, DEFENSE_POLL_MS);
    return () => clearTimeout(timer);
  }, [waiting, state, polls, load]);

  const finished = state !== null && FINISHED.includes(state.status);
  useEffect(() => {
    if (finished) {
      router.replace(RESULT_HREF);
    }
  }, [finished, router]);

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

  const start = () =>
    run(async () => {
      try {
        const { data, error, response } = await browserApi().POST('/v1/attempts/current/defense/start');
        if (data) {
          setState(data);
          return true;
        }
        if (error?.code === 'ATTEMPT_PAUSED' || error?.code === 'INVALID_TRANSITION') {
          // O estado mudou por baixo da tela: o servidor já tem o novo (pausa, ou etapa que já seguiu).
          await load();
          if (error.code === 'ATTEMPT_PAUSED') {
            notifyError(t('pausedError'));
          }
          return true;
        }
        if (response.status === 404 || response.status === 409) {
          router.replace(DASHBOARD_HREF);
          return true;
        }
      } catch {
        // cai no retorno abaixo
      }
      return false;
    });

  const answer = (turnIndex: number, text: string) =>
    run(async () => {
      try {
        const { data, error, response } = await browserApi().POST('/v1/attempts/current/defense/answer', {
          body: { turnIndex, text },
        });
        if (data) {
          setState(data);
          return true;
        }
        if (error?.code === 'ATTEMPT_PAUSED') {
          // A tentativa foi pausada com a pergunta aberta: a resposta não foi registrada e a tela passa a mostrar a pausa.
          await load();
          notifyError(t('pausedError'));
          return true;
        }
        if (response.status === 409) {
          // Pergunta que não é mais a atual (TURN_INDEX_MISMATCH) ou tempo esgotado: o servidor já tem o estado novo.
          await load();
          notifyError(t('answerGone'));
          return true;
        }
      } catch {
        // cai no retorno abaixo
      }
      return false;
    });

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

  if (!state || finished) {
    return (
      <p role="status" className="text-small text-fg-muted">
        {t('loading')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Na refação, o cabeçalho segue o resultado de etapa da 13-06, como a teoria e o desafio. */}
      {state.status === 'RETRY_AVAILABLE' ? (
        <header>
          <p className="text-small text-fg-muted">{t('pageTitle')}</p>
          <h1 className="mt-1 font-title text-title-2 leading-tight font-bold">{t('redo.title')}</h1>
        </header>
      ) : (
        <header>
          <p className="text-small text-fg-muted">{t('eyebrow')}</p>
          <h1 className="mt-1 font-title text-title-2 leading-tight font-bold">{t('pageTitle')}</h1>
        </header>
      )}

      {state.paused ? <PausedNotice frozenRemainingSeconds={state.paused.frozenRemainingSeconds} /> : null}

      {/* Pausada, `start` e `answer` respondem 409: os botões ficam travados e a conversa segue visível. */}
      {state.status === 'AWAITING_START' ? (
        <StartView state={state} pending={pending || paused !== null} onStart={() => void start()} />
      ) : state.status === 'RETRY_AVAILABLE' ? (
        // Refazer usa o mesmo `start`: a API gera perguntas novas sobre o mesmo SHA (DEF-12).
        <RetryView state={state} pending={pending || paused !== null} onRedo={() => void start()} />
      ) : state.status === 'EVALUATING' ? (
        // Pausada, ninguém está avaliando: "em andamento" seria falso.
        paused ? null : <EvaluatingView total={state.totalQuestions} />
      ) : (
        <InterviewView
          state={state}
          pending={pending}
          paused={paused !== null}
          onAnswer={(turnIndex, text) => void answer(turnIndex, text)}
          onExpire={() => void load()}
        />
      )}
    </div>
  );
}
