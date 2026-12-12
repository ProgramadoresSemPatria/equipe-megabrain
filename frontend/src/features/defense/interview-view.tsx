'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { CARD, PRIMARY_BUTTON } from '@/features/challenge/styles';
import { formatCountdown, useCountdown } from '@/features/dashboard/use-countdown';
import { useIntegrity } from '@/hooks/use-integrity';
import type { Schemas } from '@/lib/api/client';

type DefenseState = Schemas['DefenseState'];
type DefenseQuestion = Schemas['DefenseQuestion'];
type CodeAnchor = Schemas['CodeAnchor'];

/** Limite do contrato (`DefenseAnswerRequest.text`): o campo impede passar dele para não perder a resposta. */
export const ANSWER_MAX_LENGTH = 20000;
/** Espera depois de o tempo zerar antes de pedir o estado, para o servidor já ter vencido a pergunta. */
const EXPIRE_RELOAD_DELAY_MS = 1000;
const PERCENT = 100;

interface InterviewViewProps {
  state: DefenseState;
  pending: boolean;
  /** Tentativa pausada: a pergunta fica à vista, sem relógio e sem envio (a API responde 409). */
  paused: boolean;
  onAnswer: (turnIndex: number, text: string) => void;
  onExpire: () => void;
}

function InterviewerAvatar() {
  const t = useTranslations('Defense.interview');
  return (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-control bg-purple text-caption font-bold text-white"
    >
      {t('aiAvatar')}
    </span>
  );
}

function AnchorView({ anchor }: { anchor: CodeAnchor }) {
  const t = useTranslations('Defense.interview');
  return (
    <div className="mt-3">
      <p className="flex flex-wrap items-center gap-2 text-caption text-fg-muted">
        <span className="font-mono">{anchor.path}</span>
        <span>{t('lines', { start: anchor.startLine, end: anchor.endLine })}</span>
      </p>
      {anchor.snippet ? (
        <pre className="mt-2 overflow-x-auto rounded-control border border-line bg-bg p-4 font-mono text-caption">
          {anchor.snippet}
        </pre>
      ) : null}
    </div>
  );
}

/** A conversa até aqui: perguntas respondidas ou expiradas (DEF-13). */
function PastTurns({ turns }: { turns: DefenseState['turns'] }) {
  const t = useTranslations('Defense.interview');
  return (
    <>
      {turns.map((turn) => (
        <div key={turn.index} className="flex flex-col gap-4">
          <div className="flex gap-3">
            <InterviewerAvatar />
            <div className="min-w-0 max-w-[44rem] rounded-card border border-card-border bg-option p-4">
              <span className="mb-2 inline-flex rounded-full bg-chip px-3 py-1 text-caption font-bold">
                {t('questionTag', { index: turn.index })}
              </span>
              <p className="text-small">{turn.question}</p>
            </div>
          </div>
          {turn.expired ? (
            <p className="self-end text-caption text-warn">{t('expired')}</p>
          ) : (
            <div className="min-w-0 max-w-[44rem] self-end rounded-card border border-purple bg-purple-soft p-4 text-small break-words whitespace-pre-wrap">
              {turn.answer}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function RubricCard({ rubric }: { rubric: DefenseState['rubric'] }) {
  const t = useTranslations('Defense.interview');
  return (
    <aside className={`${CARD} self-start`}>
      <h2 className="text-caption font-bold tracking-wide text-fg-subtle uppercase">{t('rubricTitle')}</h2>
      <ul className="mt-4 flex flex-col gap-3 text-small">
        {rubric.map((criterion) => (
          <li key={criterion.id} className="flex items-center justify-between gap-4">
            <span>{criterion.label}</span>
            <span className="font-bold tabular-nums">{Math.round(criterion.weight * PERCENT)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-caption text-fg-muted">{t('rubricNote')}</p>
    </aside>
  );
}

/** A pergunta atual com o campo de resposta: sem colar e com o tempo contado pelo servidor (DEF-05, DEF-07). */
function AnswerBox({
  question,
  serverTime,
  pending,
  paused,
  onAnswer,
  onExpire,
}: {
  question: DefenseQuestion;
  serverTime: string;
  pending: boolean;
  paused: boolean;
  onAnswer: (turnIndex: number, text: string) => void;
  onExpire: () => void;
}) {
  const t = useTranslations('Defense.interview');
  const [text, setText] = useState('');
  const seconds = useCountdown(question.deadlineAt, serverTime);
  const { answerProps } = useIntegrity({ stage: 'DEFENSE', questionIndex: question.index });

  const timeUp = seconds === 0;
  useEffect(() => {
    if (!timeUp) {
      return;
    }
    const timer = setTimeout(onExpire, EXPIRE_RELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [timeUp, onExpire]);

  const canSend = text.trim().length > 0 && !timeUp && !pending && !paused;

  return (
    <div className="border-t border-line p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-small text-fg-muted">
        <label htmlFor="defense-answer" className="whitespace-nowrap">
          {t('answerLabel')}
        </label>
        {/* Sem prazo (`deadlineAt` nulo na pausa) não há relógio: o tempo congelado está no aviso de pausa. */}
        {seconds !== null ? (
          <span className="flex items-center gap-3 whitespace-nowrap">
            {t('timeLabel')}
            <span
              role="timer"
              className="rounded-card border border-warn-border bg-warn-bg px-3 py-1.5 font-title text-body font-bold text-warn tabular-nums"
            >
              {formatCountdown(seconds)}
            </span>
          </span>
        ) : null}
      </div>
      <div className="flex items-end gap-3">
        <textarea
          id="defense-answer"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={ANSWER_MAX_LENGTH}
          disabled={timeUp || pending || paused}
          rows={4}
          className="min-h-28 flex-1 resize-y rounded-card border border-purple bg-bg p-4 text-small focus-visible:outline-2 focus-visible:outline-purple"
          {...answerProps}
        />
        <button
          type="button"
          onClick={() => canSend && onAnswer(question.index, text)}
          disabled={!canSend}
          aria-label={t('send')}
          className={`${PRIMARY_BUTTON} px-4`}
        >
          ➤
        </button>
      </div>
      <div className="mt-2 flex justify-between gap-4 text-caption text-fg-subtle">
        <p>{t('lockHint')}</p>
        <p className="tabular-nums">
          {text.length} / {ANSWER_MAX_LENGTH}
        </p>
      </div>
    </div>
  );
}

/** Conversa da defesa em andamento: histórico, pergunta atual e rubrica (DEF-03..07, DEF-13). */
export function InterviewView({ state, pending, paused, onAnswer, onExpire }: InterviewViewProps) {
  const t = useTranslations('Defense');
  const question = state.current;
  const index = question?.index ?? state.turns.length + 1;
  const progress = (Math.min(index, state.totalQuestions) / state.totalQuestions) * PERCENT;

  // A conversa rola por dentro e a caixa de resposta fica à vista; a pergunta nova entra no fim.
  const conversation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = conversation.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
    }
  }, [state.turns.length, question?.index]);

  return (
    <div className="flex flex-col gap-6">
      <div
        role="progressbar"
        aria-label={t('interview.title', { index, total: state.totalQuestions })}
        aria-valuemin={0}
        aria-valuemax={state.totalQuestions}
        aria-valuenow={index}
        className="h-1.5 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-purple" style={{ width: `${progress}%` }} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className="flex max-h-[calc(100dvh-6rem)] min-h-[28rem] min-w-0 flex-col rounded-card border border-card-border bg-card lg:max-h-[calc(100vh-20rem)]">
          <div ref={conversation} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
            <PastTurns turns={state.turns} />
            {question ? (
              <div className="flex gap-3">
                <InterviewerAvatar />
                <div className="min-w-0 max-w-[44rem] rounded-card border border-card-border bg-option p-4">
                  <span className="mb-2 inline-flex rounded-full bg-chip px-3 py-1 text-caption font-bold text-purple">
                    ✦ {t('interview.basedOnCode')}
                  </span>
                  <p className="text-small">{question.question}</p>
                  <AnchorView anchor={question.anchor} />
                </div>
              </div>
            ) : paused ? null : (
              <p role="status" className="text-small text-fg-muted">
                {t('interview.generating')}
              </p>
            )}
            {question && !paused ? <p className="text-caption text-purple">● {t('interview.waiting')}</p> : null}
          </div>
          {question ? (
            <AnswerBox
              // O prazo só vale para o estado em que veio: um novo estado reinicia a contagem.
              key={`${question.index}-${state.serverTime}`}
              question={question}
              serverTime={state.serverTime}
              pending={pending}
              paused={paused}
              onAnswer={onAnswer}
              onExpire={onExpire}
            />
          ) : null}
        </section>

        <div className="flex flex-col gap-4 self-start">
          <section className={CARD}>
            <h2 className="font-title text-title-3 font-bold">
              {t('interview.title', { index, total: state.totalQuestions })}
            </h2>
            <p className="mt-3 text-caption text-fg-muted">{t('interview.perAnswer')}</p>
          </section>
          <RubricCard rubric={state.rubric} />
        </div>
      </div>
    </div>
  );
}
