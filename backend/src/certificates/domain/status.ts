import type { KeyObject } from 'node:crypto';
import type { CertificatePayload } from './payload';
import { type StoredSignature, signedPayloadOf } from './signed-payload';

export type VerifiedCertificateStatus = 'VALID' | 'REVOKED' | 'EXPIRED' | 'INVALID_SIGNATURE';

export interface CertificateDates {
  expiresAt: Date;
  revokedAt: Date | null;
}

/**
 * Status exibido do certificado. Precedência (aprovada pelo time): assinatura inválida vence revogado,
 * que vence expirado, que vence válido. Um payload adulterado não merece nem o status do banco (VER-03).
 * Vence no instante da expiração: `expiresAt <= now` é Expirado (VER-12).
 */
export function certificateStatus(cert: CertificateDates, signatureValid: boolean, now: Date): VerifiedCertificateStatus {
  if (!signatureValid) return 'INVALID_SIGNATURE';
  if (cert.revokedAt) return 'REVOKED';
  if (cert.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'VALID';
}

/** Linha do certificado como guardada: assinatura e payload (verdade verificável) mais as colunas de apoio. */
export type StoredCertificate = StoredSignature & CertificateDates;

export interface ResolvedCertificate {
  /** Payload assinado, ou null se a assinatura não confere. */
  signed: CertificatePayload | null;
  /** Validade que vale: a do payload assinado; só sem assinatura válida cai na coluna `expiresAt`. */
  expiresAt: Date;
  /** Status completo, com `INVALID_SIGNATURE` (VER-03). */
  status: VerifiedCertificateStatus;
  /**
   * Status para os contratos que só conhecem VALID, REVOKED e EXPIRED (me, resultado, admin): a mesma
   * precedência e a mesma validade, ignorando a assinatura. Quem precisa dela usa `status`.
   */
  displayStatus: 'VALID' | 'REVOKED' | 'EXPIRED';
}

/**
 * Fonte única do status do certificado: a validade vem do payload assinado (a coluna `expiresAt` é só uma cópia
 * que o banco pode alterar) e a revogação vem da coluna `revokedAt`, que não está no payload porque nasce depois.
 * Admin, "meu certificado", resultado, `/me`, PDF e verificação pública passam por aqui para nunca discordarem.
 */
export function resolveCertificate(cert: StoredCertificate, key: { keyId: string; publicKey: KeyObject }, now: Date): ResolvedCertificate {
  const signed = signedPayloadOf(cert, key);
  const expiresAt = signed ? new Date(signed.expiresAt) : cert.expiresAt;
  const dates = { expiresAt, revokedAt: cert.revokedAt };
  return {
    signed,
    expiresAt,
    status: certificateStatus(dates, signed !== null, now),
    displayStatus: certificateStatus(dates, true, now) as ResolvedCertificate['displayStatus'],
  };
}
