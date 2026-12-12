'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGithubReturn } from '@/hooks/use-github-return';
import { browserApi } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';
import type { GithubReturn } from '@/lib/github';
import { notifyError } from '@/lib/notify';
import { ClosedView } from './closed-view';
import { CHALLENGE_POLL_MS } from './poll';
import { ProvisionView } from './provision-view';
import { RetryView } from './retry-view';
import { StepsView } from './steps-view';
import { TermsView } from './terms-view';

type ChallengeState = Schemas['ChallengeState'];

const DASHBOARD_HREF = '/dashboard';
const ANALYSIS_HREF = '/attempt/analysis';
const RESULT_HREF = '/attempt/result';

/** Repositório em criação, análise em andamento ou envio esperando o pipeline: o servidor muda, o web só acompanha. */
function isTransient(state: ChallengeState): boolean {
  // Tentativa pausada (ATT-09, ATT-10): nada muda sozinho até o admin retomar, e `CLOSED` pausado não termina a análise.
  if (state.paused) {
    return false;
  }
  if (state.status === 'PROVISIONING' || state.status === 'CLOSED') {
    return true;
  }
  return state.steps.some((step) => step.lastSubmission?.status === 'PENDING_PIPELINE' && step.state === 'IN_PROGRESS');
}

/** Rota da próxima tela quando o desafio já saiu desta; `null` enquanto a tela é esta. */
function leaveTarget(state: ChallengeState): string | null {
  if (state.status === 'PASSED') {
    return ANALYSIS_HREF;
  }
  // 2ª reprovação encerra a tentativa (ATT-07); o resultado mostra o motivo. `RETRY_AVAILABLE` fica nesta tela:
  // a tentativa segue em `CHALLENGE` e o dashboard mandaria de volta para cá.
  return state.status === 'FAILED' ? RESULT_HREF : null;
}

/** Mensagem do toast de erro, por etapa da tela do desafio. */
type ActionErrorKey = 'terms.actionError' | 'provision.actionError' | 'steps.actionError' | 'steps.githubUnavailable';

/**
 * 409 de quem agiu sobre um estado velho (etapa que já não é a atual, desafio que já mudou, tentativa que foi
 * pausada): recarregar corrige, e a tela mostra o estado novo.
 */
const STALE_STATE_CODES = new Set(['STEP_NOT_CURRENT', 'INVALID_TRANSITION', 'ATTEMPT_PAUSED']);

function problemCode(error: unknown): string | undefined {
  return (error as { code?: string } | undefined)?.code;
}

function isStaleState(response: Response, error: unknown): boolean {
  const code = problemCode(error);
  return response.status === 409 && code !== undefined && STALE_STATE_CODES.has(code);
}

/** A API recusou a ação por um motivo que merece mensagem própria, em vez da genérica da etapa. */
interface ActionRefused {
  errorKey: ActionErrorKey;
}

/**
 * Carrega o estado do desafio e escolhe a tela pelo que a API devolve (CHAL-01..06, CHAL-09..13, CHAL-17, CHAL-24).
 * Nota, prazo e decisão de cada etapa são do servidor: o web só mostra e pede as ações.
 */
export function Challenge({ github }: { github?: GithubReturn }) {
  const t = useTranslations('Challenge');
  useGithubReturn(github);
  const router = useRouter();
  const [state, setState] = useState<ChallengeState | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  // Na 1ª reprovação, refazer passa de novo pelo termo antes do `start` (CHAL-19).
  const [redoing, setRedoing] = useState(false);
  // Quantas consultas já saíram: só a mais recente pode mudar a tela, ou uma resposta velha desfaz um estado novo.
  const latestLoad = useRef(0);
  // Cada rodada de consulta em segundo plano, com ou sem erro, agenda a próxima.
  const [polls, setPolls] = useState(0);
  // `finish` só enfileira o encerramento (202) e pode devolver o desafio ainda `IN_PROGRESS`: guarda a tentativa
  // finalizada para seguir consultando até o servidor encerrar. Atrelado a `tryNumber`, não vaza para a refação.
  const [finishedTry, setFinishedTry] = useState<number | null>(null);

  /** Lê o estado; em segundo plano, a falha de rede é ignorada e o estado anterior fica. */
  const load = useCallback(
    async (background = false) => {
      const id = ++latestLoad.current;
      if (!background) {
        setFailed(false);
      }
      try {
        const { data, error, response } = await browserApi().GET('/v1/attempts/current/challenge');
        if (id !== latestLoad.current) {
          return;
        }
        // 404: sem tentativa ativa. 409 `STAGE_NOT_AVAILABLE`: a tentativa ainda não chegou ao desafio. Nos dois
        // casos o dashboard leva a pessoa à etapa em que ela está.
        if (response.status === 404 || (response.status === 409 && problemCode(error) === 'STAGE_NOT_AVAILABLE')) {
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

  const closing =
    state !== null && state.status === 'IN_PROGRESS' && !state.paused && finishedTry === state.tryNumber;
  const transient = state ? isTransient(state) || closing : false;
  useEffect(() => {
    if (!transient) {
      return;
    }
    const timer = setTimeout(() => {
      void load(true).finally(() => setPolls((count) => count + 1));
    }, CHALLENGE_POLL_MS);
    return () => clearTimeout(timer);
  }, [transient, state, polls, load]);

  const target = state ? leaveTarget(state) : null;
  useEffect(() => {
    if (target) {
      router.replace(target);
    }
  }, [target, router]);

  /**
   * Roda uma ação; `action` devolve o estado novo, ou `null` quando a API recusou. `errorKey` escolhe a
   * mensagem do toast: cada etapa da tela (termo, criação do repositório, envio) tem a sua, e a ação pode
   * trocá-la devolvendo `{ errorKey }` para um motivo específico.
   */
  async function run(
    action: () => Promise<ChallengeState | ActionRefused | null | 'reload'>,
    errorKey: ActionErrorKey,
  ) {
    if (pending) {
      return;
    }
    setPending(true);
    try {
      const next = await action();
      if (next === 'reload') {
        await load(true);
      } else if (next && 'errorKey' in next) {
        notifyError(t(next.errorKey));
      } else if (next) {
        // A resposta da ação é mais nova que qualquer consulta que ainda esteja voando.
        latestLoad.current += 1;
        setState(next);
      } else {
        notifyError(t(errorKey));
      }
    } catch {
      notifyError(t(errorKey));
    } finally {
      setPending(false);
    }
  }

  const start = () =>
    run(async () => {
      const { data, error, response } = await browserApi().POST('/v1/attempts/current/challenge/start', {
        body: { acceptTerms: true },
      });
      return data ?? (isStaleState(response, error) ? 'reload' : null);
    }, 'terms.actionError');

  const retryProvision = () =>
    run(async () => {
      const { data, error, response } = await browserApi().POST('/v1/attempts/current/challenge/retry-provision');
      return data ?? (isStaleState(response, error) ? 'reload' : null);
    }, 'provision.actionError');

  const submitStep = (step: number) =>
    run(async () => {
      const { data, error, response } = await browserApi().POST('/v1/attempts/current/challenge/steps/{n}/submit', {
        params: { path: { n: step } },
      });
      // 503: sem push registrado e o GitHub não respondeu (CHAL-21); nada foi gasto, então reenviar é seguro.
      if (response.status === 503) {
        return { errorKey: 'steps.githubUnavailable' };
      }
      // A resposta é só o envio; o estado da etapa vem da consulta.
      return data || isStaleState(response, error) ? 'reload' : null;
    }, 'steps.actionError');

  const finish = () =>
    run(async () => {
      const { data, error, response } = await browserApi().POST('/v1/attempts/current/challenge/finish');
      if (data) {
        setFinishedTry(data.tryNumber);
      }
      return data ?? (isStaleState(response, error) ? 'reload' : null);
    }, 'steps.actionError');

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

  if (!state || target) {
    return (
      <p role="status" className="text-small text-fg-muted">
        {t('loading')}
      </p>
    );
  }

  switch (state.status) {
    case 'NOT_STARTED':
      return <TermsView state={state} pending={pending} onStart={() => void start()} />;
    case 'PROVISIONING':
    case 'PROVISION_FAILED':
      return (
        <ProvisionView state={state} pending={pending} onRetry={() => void retryProvision()} />
      );
    case 'IN_PROGRESS':
      return (
        <StepsView
          state={state}
          pending={pending}
          closing={closing}
          onSubmit={(step) => void submitStep(step)}
          onFinish={() => void finish()}
          onExpire={() => void load(true)}
        />
      );
    case 'CLOSED':
      return <ClosedView state={state} />;
    case 'RETRY_AVAILABLE':
      // O `start` da refação cria um repositório novo com seed nova e devolve `PROVISIONING`.
      return redoing ? (
        <TermsView state={state} pending={pending} onStart={() => void start()} />
      ) : (
        <RetryView state={state} onRedo={() => setRedoing(true)} />
      );
    default:
      // PASSED e FAILED já estão a caminho de outra tela.
      return (
        <p role="status" className="text-small text-fg-muted">
          {t('loading')}
        </p>
      );
  }
}
