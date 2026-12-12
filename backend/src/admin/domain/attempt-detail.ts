import { certificateStatus } from '../../certificates/domain/status';
import type { AttemptStatus, SignalKind, Stage, Track } from '@prisma/client';

type Json = Record<string, unknown>;

export interface AttemptDetailSource {
  id: string;
  track: Track;
  status: AttemptStatus;
  pausedFrom: AttemptStatus | null;
  createdAt: Date;
  updatedAt: Date;
  endedAt: Date | null;
  theoryTries: number;
  challengeTries: number;
  defenseTries: number;
  theoryScore: number | null;
  challengeScore: number | null;
  defenseScore: number | null;
  finalScore: number | null;
  llmCostUsdMicros: number;
  user: { id: string; name: string; email: string; cooldownUntil: Date | null };
  certificate: { code: string; issuedAt: Date; expiresAt: Date; revokedAt: Date | null; revokeReason: string | null } | null;
  challengeRuns: Array<{ tryNumber: number; repoUrl: string | null }>;
  signals: Array<{ id: string; kind: SignalKind; stage: Stage; occurredAt: Date; detail: Json | null }>;
  alerts: Array<{ id: string; kind: string; message: string; createdAt: Date; resolvedAt: Date | null }>;
  timeline: Array<{ kind: string; at: Date; data: Json | null }>;
}

// Ordem do resumo: tipo na ordem do enum `SignalKind` e, dentro do tipo, a ordem das etapas.
const KIND_ORDER: readonly SignalKind[] = ['TAB_SWITCH', 'WINDOW_BLUR', 'PASTE_ATTEMPT', 'COPY_ATTEMPT', 'QUICK_ANSWER_AFTER_RETURN', 'CONCENTRATED_COMMIT'];
const STAGE_ORDER: readonly Stage[] = ['THEORY', 'CHALLENGE', 'DEFENSE'];

// Chaves do `detail` que apontam a questão ou a pergunta; o resto (ex.: commitSharePercent) vai ao resumo.
const REF_KEYS = ['questionIndex', 'turnIndex'] as const;

const iso = (date: Date) => date.toISOString();
const byTime = <T>(time: (item: T) => Date) => (a: T, b: T) => time(a).getTime() - time(b).getTime();

function summarizeSignals(signals: AttemptDetailSource['signals']) {
  const groups = new Map<string, AttemptDetailSource['signals']>();
  for (const signal of [...signals].sort(byTime((s) => s.occurredAt))) {
    const key = `${signal.kind}|${signal.stage}`;
    groups.set(key, [...(groups.get(key) ?? []), signal]);
  }

  return [...groups.values()]
    .sort((a, b) => KIND_ORDER.indexOf(a[0]!.kind) - KIND_ORDER.indexOf(b[0]!.kind) || STAGE_ORDER.indexOf(a[0]!.stage) - STAGE_ORDER.indexOf(b[0]!.stage))
    .map((group) => {
      const refs = [...new Set(group.flatMap((s) => REF_KEYS.map((key) => s.detail?.[key]).filter((v): v is number => typeof v === 'number')))].sort((a, b) => a - b);
      const extra = Object.fromEntries(Object.entries(group[0]!.detail ?? {}).filter(([key]) => !(REF_KEYS as readonly string[]).includes(key)));
      return {
        kind: group[0]!.kind,
        stage: group[0]!.stage,
        count: group.length,
        refs,
        ...(Object.keys(extra).length > 0 && { detail: extra }),
      };
    });
}

/** ADM-02 e INT-04: monta o detalhe da tentativa (contrato `AdminAttemptDetail`), só para admin. */
export function buildAttemptDetail(source: AttemptDetailSource, now: Date) {
  const repoUrl = [...source.challengeRuns].sort((a, b) => b.tryNumber - a.tryNumber).find((run) => run.repoUrl)?.repoUrl ?? null;

  return {
    id: source.id,
    user: { ...source.user, cooldownUntil: source.user.cooldownUntil ? iso(source.user.cooldownUntil) : null },
    track: source.track,
    status: source.status,
    pausedFrom: source.pausedFrom,
    createdAt: iso(source.createdAt),
    updatedAt: iso(source.updatedAt),
    endedAt: source.endedAt ? iso(source.endedAt) : null,
    stageTries: { theory: source.theoryTries, challenge: source.challengeTries, defense: source.defenseTries },
    scores: { theory: source.theoryScore, challenge: source.challengeScore, defense: source.defenseScore, final: source.finalScore },
    certificate: source.certificate && {
      code: source.certificate.code,
      // `expiresAt` já vem do payload assinado (loader); o contrato do admin só tem VALID, REVOKED e EXPIRED.
      status: certificateStatus(source.certificate, true, now) as 'VALID' | 'REVOKED' | 'EXPIRED',
      revokedAt: source.certificate.revokedAt ? iso(source.certificate.revokedAt) : null,
      revokeReason: source.certificate.revokeReason,
    },
    repoUrl,
    signals: {
      summary: summarizeSignals(source.signals),
      items: [...source.signals].sort(byTime((s) => s.occurredAt)).map((s) => ({
        id: s.id,
        kind: s.kind,
        stage: s.stage,
        occurredAt: iso(s.occurredAt),
        ...(s.detail && { detail: s.detail }),
      })),
    },
    alerts: [...source.alerts].sort(byTime((a) => a.createdAt)).map((a) => ({
      id: a.id,
      kind: a.kind,
      message: a.message,
      createdAt: iso(a.createdAt),
      resolvedAt: a.resolvedAt ? iso(a.resolvedAt) : null,
    })),
    llmCostUsdMicros: source.llmCostUsdMicros,
    timeline: [...source.timeline].sort(byTime((e) => e.at)).map((e) => ({ kind: e.kind, at: iso(e.at), data: e.data })),
  };
}
