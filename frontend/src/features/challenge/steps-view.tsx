'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { formatCountdown, useCountdown } from '@/features/dashboard/use-countdown';
import { PausedNotice } from '@/components/paused-notice';
import type { Schemas } from '@/lib/api/client';
import { CHALLENGE_POLL_MS } from './poll';
import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';

type ChallengeState = Schemas['ChallengeState'];
type ChallengeStep = Schemas['ChallengeStep'];
type StepSubmission = Schemas['StepSubmission'];
type TestResult = Schemas['TestResult'];

const TOTAL_STEPS = 3;
const SHORT_SHA_LENGTH = 7;

const STEP_TONE = {
  DONE: 'bg-pass-bg text-pass',
  IN_PROGRESS: 'bg-purple-soft text-purple',
  LOCKED: 'bg-chip text-fg-muted',
} as const;

interface StepsViewProps {
  state: ChallengeState;
  pending: boolean;
  /** O `finish` foi aceito e o servidor ainda não encerrou o desafio: só aguardar. */
  closing: boolean;
  onSubmit: (step: number) => void;
  onFinish: () => void;
  onExpire: () => void;
}

const shortSha = (sha: string) => sha.slice(0, SHORT_SHA_LENGTH);

/** Tempo restante do desafio pelo relógio da API; zerado, pede o estado, porque o servidor é quem encerra (CHAL-05). */
function Timer({ deadlineAt, serverTime, onExpire }: { deadlineAt: string; serverTime: string; onExpire: () => void }) {
  const seconds = useCountdown(deadlineAt, serverTime);
  const timeUp = seconds === 0;
  useEffect(() => {
    if (!timeUp) {
      return;
    }
    const timer = setTimeout(onExpire, CHALLENGE_POLL_MS);
    return () => clearTimeout(timer);
  }, [timeUp, onExpire]);

  return (
    <span
      role="timer"
      className="rounded-card border border-warn-border bg-warn-bg px-3 py-1.5 font-title text-body font-bold text-warn tabular-nums"
    >
      {formatCountdown(seconds ?? 0)}
    </span>
  );
}

/** Resultado do `grade.yml` do último push para a etapa; é só informativo, quem decide é o envio (CHAL-12). */
function pushTests(state: ChallengeState, step: number) {
  return state.lastPush?.pipeline?.steps.find((entry) => entry.step === step) ?? null;
}

/** Resultado e commit que o cartão mostra: o aceito, se concluída; o do último push, se em andamento. */
function stepSummary(step: ChallengeStep, state: ChallengeState) {
  if (step.state === 'DONE') {
    return { passed: step.testsPassed, total: step.testsTotal, sha: step.acceptedSha };
  }
  const push = step.state === 'IN_PROGRESS' ? pushTests(state, step.number) : null;
  return push ? { passed: push.passed, total: push.total, sha: state.lastPush?.sha ?? null } : null;
}

/** Mensagem do painel de testes quando o último push não traz testes da etapa atual (`lastPush.pipeline`). */
function PipelineNote({ pipeline }: { pipeline: NonNullable<ChallengeState['lastPush']>['pipeline'] | undefined }) {
  const t = useTranslations('Challenge.steps.tests');
  switch (pipeline?.status) {
    case 'PENDING':
      return (
        <p role="status" className="text-small text-fg-muted">
          {t('queued')}
        </p>
      );
    case 'RUNNING':
      return (
        <p role="status" className="text-small text-fg-muted">
          {t('running')}
        </p>
      );
    case 'NOT_FOUND':
      return (
        <p role="status" className="text-small text-warn">
          {t('notFound')}
        </p>
      );
    case 'COMPLETED':
      return <p className="text-small text-fg-muted">{t('noStepResult')}</p>;
    default:
      return <p className="text-small text-fg-muted">{t('empty')}</p>;
  }
}

function StepCard({ step, state }: { step: ChallengeStep; state: ChallengeState }) {
  const t = useTranslations('Challenge.steps');
  const summary = stepSummary(step, state);

  let meta = t('noPush');
  if (step.state === 'LOCKED') {
    meta = t('unlocksAfter', { number: step.number - 1 });
  } else if (summary && summary.passed !== null && summary.total !== null) {
    const counts = t('testsCount', { passed: summary.passed, total: summary.total });
    meta = summary.sha ? `${counts} · ${shortSha(summary.sha)}` : counts;
  }

  return (
    <li
      aria-current={step.number === state.currentStep ? 'step' : undefined}
      className={`rounded-card border p-5 ${step.number === state.currentStep ? 'border-purple bg-purple-soft' : 'border-card-border bg-card'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption font-bold tracking-wide text-fg-muted uppercase">
          {t('label', { number: step.number })}
        </span>
        <span className={`rounded-full px-3 py-1 text-caption font-bold ${STEP_TONE[step.state]}`}>
          {t(`state.${step.state}`)}
        </span>
      </div>
      <p className="mt-3 text-small font-bold">{step.title}</p>
      <p className="mt-1 font-mono text-caption text-fg-muted">{meta}</p>
    </li>
  );
}

function TestList({ tests }: { tests: readonly TestResult[] }) {
  const t = useTranslations('Challenge.steps.tests');
  return (
    <ul className="mt-4 flex flex-col gap-2">
      {tests.map((test) => (
        <li
          key={test.name}
          className="flex items-center justify-between gap-3 rounded-control bg-option px-4 py-3 font-mono text-small"
        >
          <span className={`min-w-0 break-all ${test.passed ? '' : 'text-fail'}`}>
            <span aria-hidden="true">{test.passed ? '✓' : '✕'} </span>
            {test.name}
          </span>
          <span className={`shrink-0 ${test.passed ? 'text-pass' : 'text-fail'}`}>{test.passed ? t('passed') : t('failed')}</span>
        </li>
      ))}
    </ul>
  );
}

/** A decisão do envio da etapa: arquivos fora do escopo, testes que falharam ou pipeline não encontrado (CHAL-10, CHAL-13, CHAL-24). */
function Decision({ submission }: { submission: StepSubmission }) {
  const t = useTranslations('Challenge.decision');

  if (submission.status === 'REJECTED_FILES') {
    return (
      <div role="alert" className="rounded-card border border-fail-border bg-fail-bg p-5">
        <p className="text-small font-bold">
          {t('filesTitle', { count: submission.forbiddenFiles.length, step: submission.step })}
        </p>
        <p className="mt-1 text-small text-fg-muted">{t('filesBody')}</p>
        <ul className="mt-4 flex flex-col gap-2">
          {submission.forbiddenFiles.map((file) => (
            <li key={file} className="rounded-control bg-canvas px-4 py-2 font-mono text-small break-all text-fail">
              {file}
            </li>
          ))}
        </ul>
        {submission.revertCommand ? (
          <>
            <p className="mt-4 text-small font-bold">{t('revert')}</p>
            <code className="mt-2 block rounded-control bg-canvas px-4 py-3 font-mono text-small break-all">
              {submission.revertCommand}
            </code>
          </>
        ) : null}
      </div>
    );
  }

  if (submission.status === 'REJECTED_TESTS') {
    const failed = submission.tests.filter((test) => !test.passed);
    return (
      <div role="alert" className="rounded-card border border-fail-border bg-fail-bg p-5">
        <p className="text-small font-bold">{t('testsTitle', { count: failed.length, step: submission.step })}</p>
        <p className="mt-1 text-small text-fg-muted">{t('testsBody')}</p>
        <ul className="mt-4 flex flex-col gap-2">
          {failed.map((test) => (
            <li key={test.name} className="rounded-control bg-canvas px-4 py-2 font-mono text-small break-all text-fail">
              {test.name}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (submission.status === 'PIPELINE_NOT_FOUND') {
    return (
      <div role="alert" className="rounded-card border border-warn-border bg-warn-bg p-5">
        <p className="text-small font-bold">{t('pipelineNotFound')}</p>
        <p className="mt-1 text-small text-fg-muted">{t('pipelineNotFoundBody')}</p>
      </div>
    );
  }

  return null;
}

/** As três etapas, o painel da atual com os testes do último push e as ações de enviar e finalizar (CHAL-05..13, CHAL-17, CHAL-24). */
export function StepsView({ state, pending, closing, onSubmit, onFinish, onExpire }: StepsViewProps) {
  const t = useTranslations('Challenge.steps');
  const locale = useLocale();
  const [confirming, setConfirming] = useState(false);
  const paused = state.paused !== null;

  const current = state.steps.find((step) => step.number === state.currentStep);
  if (!current) {
    return null;
  }
  const submission = current.lastSubmission;
  const waitingPipeline = submission?.status === 'PENDING_PIPELINE';
  const push = pushTests(state, current.number);
  const doneCount = state.steps.filter((step) => step.state === 'DONE').length;
  const receivedAt = state.lastPush
    ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(
        new Date(state.lastPush.receivedAt),
      )
    : null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-small text-fg-muted">{t('eyebrow')}</p>
          <h1 className="mt-1 font-title text-title-2 leading-tight font-bold">
            {t('title', { current: current.number, total: TOTAL_STEPS })}
          </h1>
        </div>
        {state.deadlineAt ? (
          <div className="flex items-center gap-3 text-small text-fg-muted">
            {t('timeLabel')}
            <Timer
              // O prazo só vale para o estado em que veio: um novo estado reinicia a contagem.
              key={state.serverTime}
              deadlineAt={state.deadlineAt}
              serverTime={state.serverTime}
              onExpire={onExpire}
            />
          </div>
        ) : null}
      </header>

      {state.repo ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-card-border bg-card px-5 py-4">
          <p className="flex flex-wrap items-center gap-3">
            <code className="font-mono text-small">{state.repo.fullName}</code>
            {state.variant ? (
              <span className="rounded-control bg-purple-soft px-2.5 py-1 text-caption font-bold text-purple">
                {t('variant', { variant: state.variant })}
              </span>
            ) : null}
          </p>
          <a
            href={state.repo.url}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-control border border-card-border px-4 py-2.5 text-small font-bold whitespace-nowrap hover:bg-option"
          >
            {t('openRepo')}
          </a>
        </div>
      ) : null}

      {state.paused ? <PausedNotice frozenRemainingSeconds={state.paused.frozenRemainingSeconds} /> : null}

      <ol className="grid gap-4 md:grid-cols-3">
        {state.steps.map((step) => (
          <StepCard key={step.number} step={step} state={state} />
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className={`${CARD} flex min-w-0 flex-col gap-5`}>
          <h2 className="font-title text-title-3 font-bold">{current.title}</h2>
          <p className="text-small leading-relaxed text-fg-muted">{current.instructions}</p>

          {submission && submission.status !== 'ACCEPTED' ? <Decision submission={submission} /> : null}
          {waitingPipeline ? (
            <p role="status" className="text-small font-bold text-warn">
              {t('waitingPipeline')}
            </p>
          ) : null}

          <div className="border-t border-line pt-5">
            {push ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-small font-bold">{t('tests.title', { sha: shortSha(state.lastPush!.sha) })}</p>
                  <p className="text-small font-bold text-warn">
                    {t('tests.summary', { passed: push.passed, total: push.total })}
                  </p>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
                  <div
                    className="h-full rounded-full bg-warn"
                    style={{ width: `${push.total ? (push.passed / push.total) * 100 : 0}%` }}
                  />
                </div>
                <TestList tests={push.tests} />
                <p className="mt-4 text-caption text-fg-subtle">{t('tests.rule')}</p>
              </>
            ) : (
              <PipelineNote pipeline={state.lastPush?.pipeline} />
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-4 self-start">
          <section className={CARD}>
            <h2 className="text-small font-bold">{t('allowed.title')}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {current.allowedFiles.map((file) => (
                <li key={file} className="rounded-control bg-option px-3 py-2 font-mono text-caption">
                  {file}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-caption text-fg-subtle">{t('allowed.hint')}</p>
          </section>

          {state.lastPush ? (
            <section className={CARD}>
              <h2 className="text-small font-bold">{t('lastPush.title')}</h2>
              <p className="mt-2 flex justify-between font-mono text-small">
                <span>{shortSha(state.lastPush.sha)}</span>
                <span className="text-fg-muted">{receivedAt}</span>
              </p>
              <p className="mt-2 text-caption text-fg-subtle">
                {state.lastPush.afterDeadline ? t('lastPush.afterDeadline') : t('lastPush.hint')}
              </p>
            </section>
          ) : null}

          {/* Em computador as ações ficam coladas no fim da janela, para o botão de enviar não sair da tela. */}
          {/* Pausada (ATT-09), a API recusa qualquer envio ou finalização com 409: não há ação para oferecer. */}
          {paused ? null : (
            <div className="flex flex-col gap-4 lg:sticky lg:bottom-0 lg:z-10 lg:-mb-8 lg:bg-canvas lg:pt-2 lg:pb-8">
              {/* Com a última etapa aceita não há o que enviar: sobra "Finalizar" (o servidor responderia 409). */}
              {current.state === 'DONE' ? null : (
                <button
                  type="button"
                  onClick={() => onSubmit(current.number)}
                  disabled={pending || waitingPipeline || confirming || closing}
                  className={PRIMARY_BUTTON}
                >
                  {t('submit', { step: current.number })}
                </button>
              )}

              {closing ? (
                <p role="status" className="text-small font-bold text-warn">
                  {t('closing')}
                </p>
              ) : confirming ? (
                <div className="rounded-card border border-warn-border bg-warn-bg p-5">
                  <p className="text-small">{t('finish.confirm', { done: doneCount, total: TOTAL_STEPS })}</p>
                  <div className="mt-4 flex gap-3">
                    <button
                      type="button"
                      onClick={onFinish}
                      disabled={pending}
                      className="inline-flex h-10 items-center rounded-control bg-fail px-4 text-small font-bold text-white disabled:opacity-50"
                    >
                      {t('finish.confirmButton')}
                    </button>
                    <button type="button" onClick={() => setConfirming(false)} className={SECONDARY_BUTTON}>
                      {t('finish.back')}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirming(true)} disabled={pending} className={SECONDARY_BUTTON}>
                  {t('finish.button')}
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
