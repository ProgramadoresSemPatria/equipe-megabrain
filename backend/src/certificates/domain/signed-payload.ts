import type { KeyObject } from 'node:crypto';
import { type CertificatePayload, readPayload } from './payload';
import { type Json, canonicalize, hashPayload, verifyPayload } from './signing';

export interface StoredSignature {
  code: string;
  payload: unknown;
  payloadHash: string;
  signature: string;
  keyId: string;
}

/**
 * Confere hash e assinatura do payload guardado (VER-02) e devolve o payload assinado, ou null se algo não bate.
 * O payload precisa ser do próprio certificado (mesmo código): copiar payload, hash e assinatura de outro não vale.
 */
export function signedPayloadOf(cert: StoredSignature, key: { keyId: string; publicKey: KeyObject }): CertificatePayload | null {
  if (cert.keyId !== key.keyId) return null;
  try {
    const canonical = canonicalize(cert.payload as Json);
    if (hashPayload(canonical) !== cert.payloadHash || !verifyPayload(canonical, cert.signature, key.publicKey)) return null;
    const payload = readPayload(cert.payload);
    return payload.code === cert.code ? payload : null;
  } catch {
    return null;
  }
}
