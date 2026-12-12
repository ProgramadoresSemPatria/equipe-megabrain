import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { verifyUrl } from '../certificates/domain/payload';
import { resolveCertificate } from '../certificates/domain/status';
import { SigningKeyService } from '../certificates/signing-key.service';
import { transition } from '../attempts/domain/attempt-state';
import { currentAttempt } from '../attempts/user-state';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { timing } from '../config/domain/timing';
import { evaluationView } from '../defense/domain/defense';
import { storedEvaluationOf } from '../defense/stored-evaluation';
import { type AttemptJob, JobsService } from '../jobs/jobs.service';
import { CERTIFICATES_ISSUE_QUEUE } from '../jobs/queues';
import { PrismaService } from '../prisma/prisma.service';
import { type Locale, reviewSummary } from '../review/domain/review';
import { storedCriteriaOf } from '../review/stored-review';
import { APPROVAL_MARK, PASS_MARK, finalScore } from './domain/scores';

export type FinalizeJobData = AttemptJob;

const WEIGHTS = { THEORY: 0.2, CHALLENGE: 0.4, DEFENSE: 0.4 } as const;
type StageName = keyof typeof WEIGHTS;

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Resultado consolidado (RES-01..04): nota final, aprovação, carência e a decomposição das notas. */
@Injectable()
export class ResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly keys: SigningKeyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Job `results.finalize` (RES-01..03): idempotente, só age em `EVALUATING`. Aprovada (nota final 70 ou mais e nenhuma
   * etapa abaixo de 60) vai para `APPROVED`; senão `FAILED` com carência. Sinais de integridade nunca entram na conta (INT-03).
   */
  async finalize({ attemptId }: FinalizeJobData): Promise<void> {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    // Aprovada que ainda não enfileirou a emissão (falha entre o commit e o envio): o reenvio do job conserta.
    if (attempt?.status === 'APPROVED') return void (await this.jobs.send(CERTIFICATES_ISSUE_QUEUE, { attemptId }));
    if (attempt?.status !== 'EVALUATING') return;
    const { theoryScore, challengeScore, defenseScore } = attempt;
    if (theoryScore === null || challengeScore === null || defenseScore === null) throw new Error(`Tentativa ${attemptId} sem as 3 notas de etapa`);

    const { score, approved } = finalScore(theoryScore, challengeScore, defenseScore);
    const next = transition({ status: 'EVALUATING' }, approved ? 'APPROVE' : 'FAIL');
    if (!next.ok) return;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.attempt.updateMany({ where: { id: attemptId, status: 'EVALUATING' }, data: { status: next.state.status, finalScore: score, endedAt: now } });
      if (moved.count !== 1 || approved) return;
      // RES-03: a carência (3 dias; zero no modo demo) começa quando a tentativa reprova.
      await tx.user.update({ where: { id: attempt.userId }, data: { cooldownUntil: new Date(now.getTime() + timing(this.config.demoMode).graceMs) } });
    });
    // CERT-01: a aprovação enfileira a emissão do certificado (idempotente por tentativa).
    if (approved) await this.jobs.send(CERTIFICATES_ISSUE_QUEUE, { attemptId });
  }

  async result(userId: string, locale: Locale) {
    const attempt = await currentAttempt(this.prisma, userId);
    if (!attempt) throw new DomainError(404, 'NO_ACTIVE_ATTEMPT', 'Nenhuma tentativa');

    const [user, run, session, certificate] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.prisma.challengeRun.findFirst({ where: { attemptId: attempt.id, review: { isNot: null } }, orderBy: { tryNumber: 'desc' }, include: { review: true } }),
      this.prisma.defenseSession.findFirst({ where: { attemptId: attempt.id, evaluation: { not: Prisma.DbNull } }, orderBy: { tryNumber: 'desc' } }),
      this.prisma.certificate.findUnique({ where: { attemptId: attempt.id } }),
    ]);
    const now = new Date();
    // Status e validade pela fonte única (payload assinado + `revokedAt`), a mesma do certificado e da verificação.
    const resolved = certificate && resolveCertificate(certificate, this.keys, now);
    const done = attempt.status === 'APPROVED' || attempt.status === 'FAILED';
    const scores: Record<StageName, number | null> = { THEORY: attempt.theoryScore, CHALLENGE: attempt.challengeScore, DEFENSE: attempt.defenseScore };
    const failedByFinal = attempt.status === 'FAILED' && attempt.finalScore !== null;

    return {
      attemptId: attempt.id,
      track: attempt.track,
      status: done ? attempt.status : 'PENDING',
      attemptStatus: attempt.status,
      pausedFrom: attempt.pausedFrom,
      failureReason: attempt.status === 'FAILED' ? (failedByFinal ? 'FINAL_BELOW_MINIMUM' : 'STAGE_FAILED_TWICE') : null,
      failedStage: attempt.status === 'FAILED' && !failedByFinal ? failedStage(scores) : null,
      stages: (Object.keys(WEIGHTS) as StageName[]).map((stage) => ({
        stage,
        score: scores[stage],
        weight: WEIGHTS[stage],
        points: scores[stage] !== null && scores[stage]! >= PASS_MARK ? round1(scores[stage]! * WEIGHTS[stage]) : null,
      })),
      finalScore: attempt.finalScore,
      thresholds: { stageMinimum: PASS_MARK, finalMinimum: APPROVAL_MARK },
      review: run?.review ? reviewSummary(run.review.score, storedCriteriaOf(run.review), locale) : null,
      defense: session?.evaluation ? evaluationView(storedEvaluationOf(session), locale) : null,
      cooldownUntil: attempt.status === 'FAILED' ? (user.cooldownUntil?.toISOString() ?? null) : null,
      certificate: resolved && certificate && {
        code: certificate.code,
        track: attempt.track,
        status: resolved.displayStatus,
        issuedAt: certificate.issuedAt.toISOString(),
        expiresAt: resolved.expiresAt.toISOString(),
        finalScore: attempt.finalScore,
        verifyUrl: verifyUrl(this.config.frontendOrigin, certificate.code),
      },
    };
  }
}

/** A etapa que encerrou a tentativa: a primeira sem nota ou abaixo de 60 (ATT-07). */
function failedStage(scores: Record<StageName, number | null>): StageName {
  return (['THEORY', 'CHALLENGE', 'DEFENSE'] as const).find((stage) => scores[stage] === null || scores[stage]! < PASS_MARK) ?? 'DEFENSE';
}

