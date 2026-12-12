import type { PrismaClient } from '@prisma/client';
import type { MeState } from '../auth/domain/me';
import { resolveCertificate } from '../certificates/domain/status';
import type { SigningKeyService } from '../certificates/signing-key.service';
import { attemptSummary } from './domain/attempt-summary';

/** "current" do contrato: a tentativa ativa ou, se não houver, a última encerrada. */
export async function currentAttempt(prisma: PrismaClient, userId: string) {
  return (
    (await prisma.attempt.findFirst({ where: { userId, status: { notIn: ['APPROVED', 'FAILED'] } } })) ??
    (await prisma.attempt.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }))
  );
}

/** Estado do usuário que decide /v1/me e a criação de tentativa (ATT-02, ATT-03, ATT-05). */
export async function loadUserState(prisma: PrismaClient, keys: SigningKeyService, userId: string, frontendOrigin: string): Promise<MeState> {
  const [user, active, certificate] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { github: true } }),
    prisma.attempt.findFirst({ where: { userId, status: { notIn: ['APPROVED', 'FAILED'] } } }),
    prisma.certificate.findFirst({ where: { attempt: { userId } }, orderBy: { issuedAt: 'desc' }, include: { attempt: true } }),
  ]);

  return {
    github: user.github ? { login: user.github.login } : null,
    activeAttempt: active ? attemptSummary(active) : null,
    cooldownUntil: user.cooldownUntil,
    certifiedTrack: user.certifiedTrack,
    certificate: certificate && {
      code: certificate.code,
      track: certificate.attempt.track,
      issuedAt: certificate.issuedAt,
      // Validade do payload assinado (a mesma do certificado e da verificação), não da coluna.
      expiresAt: resolveCertificate(certificate, keys, new Date()).expiresAt,
      revokedAt: certificate.revokedAt,
      finalScore: certificate.attempt.finalScore ?? 0,
      verifyUrl: `${frontendOrigin}/verify/${certificate.code}`,
    },
  };
}
