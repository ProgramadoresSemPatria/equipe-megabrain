import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CODE_PATTERN } from '../certificates/domain/signing';
import { resolveCertificate } from '../certificates/domain/status';
import { SigningKeyService } from '../certificates/signing-key.service';
import { DomainError } from '../common/domain-error';
import { isStoredEvaluation, isStoredTurns } from '../defense/domain/defense';
import { PrismaService } from '../prisma/prisma.service';
import { type Locale, isStoredReviewCriteria } from '../review/domain/review';
import { type ChallengeContent, loadChallengeContent } from '../review/challenge-content';
import { buildEvidence } from './domain/evidence';

const PUBLIC_KEY_URL = '/.well-known/skillproof-signing-key';

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: SigningKeyService,
  ) {}

  private content(track: Parameters<typeof loadChallengeContent>[0]): ChallengeContent | null {
    try {
      return loadChallengeContent(track);
    } catch (error) {
      this.logger.warn(`Sem conteúdo do desafio para ${track}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  async verify(code: string, locale: Locale, now = new Date()) {
    const cert = CODE_PATTERN.test(code)
      ? await this.prisma.certificate.findUnique({ where: { code }, include: { attempt: { include: { user: { select: { name: true } } } } } })
      : null;
    if (!cert) throw new DomainError(404, 'CERTIFICATE_NOT_FOUND', 'Certificado não encontrado');

    // Com a assinatura válida, o cabeçalho e a validade vêm do payload assinado, não das colunas (que o banco pode alterar).
    const { signed, expiresAt, status } = resolveCertificate(cert, this.keys, now);
    const valid = signed !== null;
    const { attempt } = cert;
    return {
      code: cert.code,
      status,
      name: signed?.name ?? attempt.user.name,
      track: signed?.track ?? attempt.track,
      issuedAt: signed?.issuedAt ?? cert.issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      revokedAt: cert.revokedAt?.toISOString() ?? null,
      finalScore: signed?.scores.final ?? attempt.finalScore ?? 0,
      signature: { valid, algorithm: 'Ed25519' as const, keyId: cert.keyId, payloadHash: cert.payloadHash, publicKeyUrl: PUBLIC_KEY_URL },
      // Revogado e assinatura inválida mostram só o cabeçalho (exceção a VER-05..09).
      evidence: status === 'VALID' || status === 'EXPIRED' ? await this.evidence(attempt.id, attempt.track, locale) : null,
    };
  }

  private async evidence(attemptId: string, track: Parameters<typeof loadChallengeContent>[0], locale: Locale) {
    const [attempt, theory, run, defense, timeline] = await Promise.all([
      this.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId }, select: { theoryScore: true, challengeScore: true, defenseScore: true } }),
      this.prisma.theorySession.findFirst({ where: { attemptId, finishedAt: { not: null } }, orderBy: { tryNumber: 'desc' }, select: { answers: true, questions: true } }),
      this.prisma.challengeRun.findFirst({
        where: { attemptId, review: { isNot: null } },
        orderBy: { tryNumber: 'desc' },
        select: { repoUrl: true, finalSha: true, review: true, submissions: { select: { step: true, status: true, testResults: true, createdAt: true } } },
      }),
      this.prisma.defenseSession.findFirst({ where: { attemptId, evaluation: { not: Prisma.DbNull } }, orderBy: { tryNumber: 'desc' }, select: { evaluation: true, turns: true } }),
      this.prisma.timelineEvent.findMany({ where: { attemptId }, select: { kind: true, at: true, data: true } }),
    ]);
    if (attempt.theoryScore === null || attempt.challengeScore === null || attempt.defenseScore === null || !theory || !run?.review || !run.repoUrl || !run.finalSha || !defense) {
      // Dado incompleto não derruba a página pública: o status segue a assinatura e as evidências saem null. O admin vê o log.
      const missing = [
        attempt.theoryScore === null && 'theoryScore',
        attempt.challengeScore === null && 'challengeScore',
        attempt.defenseScore === null && 'defenseScore',
        !theory && 'theorySession',
        !run?.review && 'codeReview',
        run?.review && (!run.repoUrl || !run.finalSha) && 'repo',
        !defense && 'defenseSession',
      ].filter(Boolean);
      this.logger.error({ event: 'verification_evidence_incomplete', attemptId, missing });
      return null;
    }
    // JSON gravado em formato inválido (registro corrompido): mesmo tratamento do dado incompleto, a página não cai e o log leva só ids.
    const theoryAnswers = theory.answers;
    const theoryValid = Array.isArray(theoryAnswers) && theoryAnswers.every((a) => typeof (a as { correct?: unknown } | null)?.correct === 'boolean') && Array.isArray(theory.questions);
    const { criteria } = run.review;
    const { evaluation, turns } = defense;
    if (!theoryValid || !isStoredReviewCriteria(criteria) || !isStoredEvaluation(evaluation) || !isStoredTurns(turns)) {
      const corrupted = [!theoryValid && 'theorySession', !isStoredReviewCriteria(criteria) && 'codeReview', !isStoredEvaluation(evaluation) && 'defenseEvaluation', !isStoredTurns(turns) && 'defenseTurns'].filter(Boolean);
      this.logger.error({ event: 'verification_evidence_corrupted', attemptId, corrupted });
      return null;
    }
    const content = this.content(track);
    return buildEvidence(
      {
        scores: { theory: attempt.theoryScore, challenge: attempt.challengeScore, defense: attempt.defenseScore },
        theory: { answers: theoryAnswers as Array<{ correct: boolean }>, totalQuestions: (theory.questions as unknown[]).length },
        run: { repoUrl: run.repoUrl, finalSha: run.finalSha, review: { score: run.review.score, criteria } },
        steps: (content?.steps.map(({ number, title }) => ({ number, title })) ?? [1, 2, 3].map((number) => ({ number, title: null }))),
        submissions: run.submissions,
        defense: { evaluation, turns },
        timeline,
      },
      locale,
    );
  }
}
