import type { AttemptSummary } from '../../attempts/domain/attempt-summary';
import { certificateStatus } from '../../certificates/domain/status';
import { canStartAttempt, type Track } from '../../attempts/domain/eligibility';

// Monta a resposta `Me` do contrato (signup/login/me). Signup e login não
// passam o estado da tentativa: o usuário ainda não tem nenhuma.
export interface MeUser {
  id: string;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
}

export interface CertificateRecord {
  code: string;
  track: Track;
  issuedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  finalScore: number;
  verifyUrl: string;
}

export interface MeState {
  github?: { login: string } | null;
  activeAttempt?: AttemptSummary | null;
  cooldownUntil?: Date | null;
  certifiedTrack?: Track | null;
  certificate?: CertificateRecord | null;
}

export interface Me {
  user: MeUser;
  github: { login: string } | null;
  activeAttempt: AttemptSummary | null;
  cooldownUntil: string | null;
  certificate: (Omit<CertificateRecord, 'issuedAt' | 'expiresAt' | 'revokedAt'> & { status: string; issuedAt: string; expiresAt: string }) | null;
  eligibility: { canStart: boolean; blockedReason: 'ATTEMPT_ACTIVE' | 'COOLDOWN' | 'CERTIFIED' | null; until: string | null };
  serverTime: string;
}

export function buildMe(user: MeUser, now: Date, state: MeState = {}): Me {
  const cert = state.certificate ?? null;
  const cooldownUntil = state.cooldownUntil && state.cooldownUntil > now ? state.cooldownUntil : null;
  // A trava de role (CERT-05) depende da role escolhida e é aplicada no POST /v1/attempts;
  // aqui a elegibilidade é a da role travada (ou de qualquer uma, se não houver).
  const eligibility = canStartAttempt(
    { hasActiveAttempt: Boolean(state.activeAttempt), cooldownUntil, certifiedTrack: state.certifiedTrack, certificate: cert },
    now,
    state.certifiedTrack ?? 'FULL_STACK',
  );

  return {
    user,
    github: state.github ?? null,
    activeAttempt: state.activeAttempt ?? null,
    cooldownUntil: cooldownUntil?.toISOString() ?? null,
    certificate: cert && {
      code: cert.code,
      track: cert.track,
      status: certificateStatus(cert, true, now),
      issuedAt: cert.issuedAt.toISOString(),
      expiresAt: cert.expiresAt.toISOString(),
      finalScore: cert.finalScore,
      verifyUrl: cert.verifyUrl,
    },
    eligibility: eligibility.ok
      ? { canStart: true, blockedReason: null, until: null }
      : {
          canStart: false,
          blockedReason: eligibility.reason === 'ACTIVE_ATTEMPT' ? 'ATTEMPT_ACTIVE' : eligibility.reason === 'COOLDOWN' ? 'COOLDOWN' : 'CERTIFIED',
          until: eligibility.reason === 'COOLDOWN' ? eligibility.until.toISOString() : null,
        },
    serverTime: now.toISOString(),
  };
}
