'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/features/challenge/styles';
import type { Schemas } from '@/lib/api/client';

type ResultState = Schemas['ResultState'];
type StageResult = ResultState['stages'][number];

const DASHBOARD_HREF = '/dashboard';
const CERTIFICATE_HREF = '/certificate';
const CRITERIA_ANCHOR = 'criterios';
const RING_RADIUS = 52;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const PERCENT = 100;

type Tone = 'pass' | 'warn' | 'fail';

const TEXT_TONE: Record<Tone, string> = { pass: 'text-pass', warn: 'text-warn', fail: 'text-fail' };
const BAR_TONE: Record<Tone, string> = { pass: 'bg-pass', warn: 'bg-warn', fail: 'bg-fail' };
const STROKE_TONE: Record<Tone, string> = { pass: 'stroke-pass', warn: 'stroke-warn', fail: 'stroke-fail' };

/** Verde a partir da nota final mínima, âmbar entre o mínimo da etapa e o da final, vermelho abaixo. */
function scoreTone(score: number, thresholds: ResultState['thresholds']): Tone {
  if (score >= thresholds.finalMinimum) {
    return 'pass';
  }
  return score >= thresholds.stageMinimum ? 'warn' : 'fail';
}

function Bar({ value, max, tone }: { value: number; max: number; tone: Tone }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-chip" aria-hidden="true">
      <div className={`h-full rounded-full ${BAR_TONE[tone]}`} style={{ width: `${Math.min(PERCENT, (value / max) * PERCENT)}%` }} />
    </div>
  );
}

function ScoreRing({ score, tone }: { score: number | null; tone: Tone }) {
  const t = useTranslations('Result');
  const filled = score === null ? 0 : (Math.min(PERCENT, score) / PERCENT) * RING_LENGTH;
  return (
    <div className="relative size-40 shrink-0">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={RING_RADIUS} fill="none" strokeWidth="9" className="stroke-chip" />
        {filled > 0 && (
          <circle
            cx="60"
            cy="60"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${filled} ${RING_LENGTH}`}
            className={STROKE_TONE[tone]}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-title text-title-1 leading-none font-bold">{score ?? '—'}</span>
        <span className="mt-1 text-caption text-fg-subtle">{t('outOf')}</span>
      </div>
    </div>
  );
}

function CopyLinkButton({ url }: { url: string }) {
  const t = useTranslations('Result.approved');
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('error');
    }
  }

  return (
    <>
      <button type="button" onClick={() => void copy()} className={SECONDARY_BUTTON}>
        {t('copyLink')}
      </button>
      {status !== 'idle' && (
        <span role="status" className={`text-small ${status === 'copied' ? 'text-pass' : 'text-fail'}`}>
          {status === 'copied' ? t('copied') : t('copyError')}
        </span>
      )}
    </>
  );
}

// O resultado traz o certificado da tentativa com o status de hoje: revogado ou vencido não "vale até" nada.
const CERTIFICATE_BODY = {
  VALID: 'approved.body',
  REVOKED: 'approved.bodyRevoked',
  EXPIRED: 'approved.bodyExpired',
} as const satisfies Record<Schemas['CertificateStatus'], string>;

function ApprovedHero({ state }: { state: ResultState }) {
  const t = useTranslations('Result');
  const format = useFormatter();
  const track = t(`tracks.${state.track}`);
  const { certificate } = state;
  const scores = {
    score: state.finalScore ?? 0,
    finalMinimum: state.thresholds.finalMinimum,
    stageMinimum: state.thresholds.stageMinimum,
  };

  return (
    <>
      <span className="inline-flex h-7 items-center rounded-full whitespace-nowrap bg-pass-bg px-3 text-caption font-bold text-pass">
        {t('approved.badge')}
      </span>
      <h2 className="mt-3 font-title text-title-2 leading-tight font-bold">{t('approved.title', { track })}</h2>
      <p className="mt-3 text-small text-fg-muted">
        {certificate
          ? t(CERTIFICATE_BODY[certificate.status], { ...scores, expires: format.dateTime(new Date(certificate.expiresAt), { dateStyle: 'long' }) })
          : t('approved.bodyIssuing', scores)}
      </p>
      {certificate && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link href={CERTIFICATE_HREF} className={PRIMARY_BUTTON}>
            {t('approved.viewCertificate')}
          </Link>
          <CopyLinkButton url={certificate.verifyUrl} />
        </div>
      )}
    </>
  );
}

function FailedHero({ state }: { state: ResultState }) {
  const t = useTranslations('Result');
  const format = useFormatter();
  const { stageMinimum, finalMinimum } = state.thresholds;
  const cooldown = state.cooldownUntil
    ? t('failed.cooldown', { date: format.dateTime(new Date(state.cooldownUntil), { dateStyle: 'long', timeStyle: 'short' }) })
    : '';
  const byStage = state.failureReason === 'STAGE_FAILED_TWICE' && state.failedStage !== null;

  return (
    <>
      <span className="inline-flex h-7 items-center rounded-full whitespace-nowrap bg-fail-bg px-3 text-caption font-bold text-fail">
        {t('failed.badge')}
      </span>
      <h2 className="mt-3 font-title text-title-2 leading-tight font-bold">
        {byStage
          ? t('failed.titleStage', { stage: t(`stages.${state.failedStage}`) })
          : t('failed.titleFinal', { score: state.finalScore ?? 0, minimum: finalMinimum })}
      </h2>
      <p className="mt-3 text-small text-fg-muted">
        {byStage
          ? t('failed.bodyStage', { stage: t(`stages.${state.failedStage}`), minimum: stageMinimum, cooldown })
          : t('failed.bodyFinal', { minimum: stageMinimum, finalMinimum, cooldown })}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {(state.review || state.defense) && (
          <a href={`#${CRITERIA_ANCHOR}`} className={PRIMARY_BUTTON}>
            {t('failed.viewCriteria')}
          </a>
        )}
        <Link href={DASHBOARD_HREF} className={SECONDARY_BUTTON}>
          {t('failed.backToPanel')}
        </Link>
      </div>
    </>
  );
}

function StageCard({ stage, thresholds }: { stage: StageResult; thresholds: ResultState['thresholds'] }) {
  const t = useTranslations('Result');
  const tone = stage.score === null ? 'fail' : scoreTone(stage.score, thresholds);
  return (
    <div className={CARD}>
      <div className="flex items-center justify-between text-small text-fg-muted">
        <span>{t(`stages.${stage.stage}`)}</span>
        <span className="text-caption text-fg-subtle">{t('weight', { percent: Math.round(stage.weight * PERCENT) })}</span>
      </div>
      <p className={`mt-3 font-title text-title-1 leading-none font-bold ${stage.score === null ? 'text-fg-subtle' : ''}`}>
        {stage.score ?? '—'}
      </p>
      <div className="mt-4">
        <Bar value={stage.score ?? 0} max={PERCENT} tone={tone} />
      </div>
    </div>
  );
}

function BreakdownTable({ state }: { state: ResultState }) {
  const t = useTranslations('Result.breakdown');
  const tStage = useTranslations('Result.stages');
  const format = useFormatter();
  const points = (value: number | null) => (value === null ? '—' : format.number(value, { maximumFractionDigits: 1 }));

  return (
    <section className={CARD}>
      <h3 className="font-title text-title-3 font-bold">{t('title')}</h3>
      <table className="mt-4 w-full text-left text-small">
        <thead className="text-caption text-fg-subtle">
          <tr>
            <th scope="col" className="py-2 font-normal">{t('stage')}</th>
            <th scope="col" className="py-2 font-normal">{t('score')}</th>
            <th scope="col" className="py-2 font-normal">{t('weight')}</th>
            <th scope="col" className="py-2 font-normal">{t('points')}</th>
          </tr>
        </thead>
        <tbody>
          {state.stages.map((stage) => (
            <tr key={stage.stage} className="border-t border-line">
              <th scope="row" className="py-3 font-bold">{tStage(stage.stage)}</th>
              <td className="py-3">{stage.score ?? '—'}</td>
              <td className="py-3">{Math.round(stage.weight * PERCENT)}%</td>
              <td className="py-3">{points(stage.points)}</td>
            </tr>
          ))}
          <tr className="border-t border-line">
            <th scope="row" className="py-3 font-bold">{t('final')}</th>
            <td />
            <td />
            <td className="py-3">{state.finalScore ?? '—'}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function CriterionRow({ label, score, maxScore, tone }: { label: string; score: number; maxScore: number; tone: Tone }) {
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4 text-small">
        <span>{label}</span>
        <span className={`font-bold ${TEXT_TONE[tone]}`}>
          {score} / {maxScore}
        </span>
      </div>
      <Bar value={score} max={maxScore} tone={tone} />
    </li>
  );
}

const CRITERION_PASS_RATIO = 0.7;
const CRITERION_WARN_RATIO = 0.5;

/** Verde com 70% ou mais dos pontos do critério, âmbar com 50% ou mais, vermelho abaixo. */
function criterionTone(score: number, maxScore: number): Tone {
  const ratio = maxScore === 0 ? 0 : score / maxScore;
  if (ratio >= CRITERION_PASS_RATIO) {
    return 'pass';
  }
  return ratio >= CRITERION_WARN_RATIO ? 'warn' : 'fail';
}

function CriteriaCards({ state }: { state: ResultState }) {
  const t = useTranslations('Result.criteria');
  const format = useFormatter();
  const { review, defense } = state;
  const formula = state.stages.map((stage) => `${format.number(stage.weight)} × ${stage.score ?? '—'}`).join(' + ');

  return (
    <div id={CRITERIA_ANCHOR} className="grid scroll-mt-6 gap-6 lg:grid-cols-2">
      {defense && (
        <section className={CARD}>
          <h3 className="font-title text-title-3 font-bold">{t('defense')}</h3>
          <ul className="mt-4 flex flex-col gap-4">
            {defense.criteria.map((item) => (
              <CriterionRow key={item.id} label={item.label} score={item.score} maxScore={item.maxScore} tone={criterionTone(item.score, item.maxScore)} />
            ))}
          </ul>
        </section>
      )}
      {(review || state.finalScore !== null) && (
        <section className={CARD}>
          <h3 className="font-title text-title-3 font-bold">{t('challenge')}</h3>
          {review && (
            <ul className="mt-4 flex flex-col gap-4">
              <CriterionRow label={t('review')} score={review.score} maxScore={review.maxScore} tone={criterionTone(review.score, review.maxScore)} />
            </ul>
          )}
          {state.finalScore !== null && (
            <p className="mt-5 flex items-center justify-between rounded-control bg-option px-4 py-3 text-small text-fg-muted">
              <span>{formula} =</span>
              <span className="font-bold text-pass">{state.finalScore}</span>
            </p>
          )}
        </section>
      )}
    </div>
  );
}

/** Aprovado (tela 08) ou reprovado (estado 16): nota final, nota por etapa e como ela foi calculada. */
export function ResultView({ state }: { state: ResultState }) {
  const approved = state.status === 'APPROVED';
  const tone: Tone = approved ? 'pass' : 'fail';

  return (
    <div className="flex flex-col gap-6">
      <section className={`${CARD} flex flex-col items-center gap-8 md:flex-row`}>
        <ScoreRing score={state.finalScore} tone={tone} />
        <div className="min-w-0 flex-1">
          {approved ? <ApprovedHero state={state} /> : <FailedHero state={state} />}
        </div>
      </section>
      <div className="grid gap-6 md:grid-cols-3">
        {state.stages.map((stage) => (
          <StageCard key={stage.stage} stage={stage} thresholds={state.thresholds} />
        ))}
      </div>
      {!approved && <BreakdownTable state={state} />}
      <CriteriaCards state={state} />
    </div>
  );
}
