import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildPayload } from './payload';
import { canonicalize, hashPayload, signPayload } from './signing';
import { certificateStatus, resolveCertificate } from './status';

const NOW = new Date('2027-01-01T00:00:00Z');
const FUTURE = new Date('2028-12-12T15:44:00Z');
const PAST = new Date('2026-12-12T15:44:00Z');
const REVOKED_AT = new Date('2026-12-20T10:00:00Z');

describe('certificateStatus', () => {
  it('VER-01 dentro da validade, sem revogação e com assinatura conferida é VALID', () => {
    expect(certificateStatus({ expiresAt: FUTURE, revokedAt: null }, true, NOW)).toBe('VALID');
  });

  it('VER-03 assinatura que não confere é INVALID_SIGNATURE no lugar de VALID', () => {
    expect(certificateStatus({ expiresAt: FUTURE, revokedAt: null }, false, NOW)).toBe('INVALID_SIGNATURE');
  });

  it('VER-12 depois da data de validade é EXPIRED', () => {
    expect(certificateStatus({ expiresAt: PAST, revokedAt: null }, true, NOW)).toBe('EXPIRED');
  });

  it('VER-12 no instante exato da validade já é EXPIRED', () => {
    expect(certificateStatus({ expiresAt: NOW, revokedAt: null }, true, NOW)).toBe('EXPIRED');
  });

  it('ADM-03 certificado revogado é REVOKED', () => {
    expect(certificateStatus({ expiresAt: FUTURE, revokedAt: REVOKED_AT }, true, NOW)).toBe('REVOKED');
  });

  it('ADM-03 revogado vence expirado', () => {
    expect(certificateStatus({ expiresAt: PAST, revokedAt: REVOKED_AT }, true, NOW)).toBe('REVOKED');
  });

  it('VER-03 assinatura inválida vence revogado e expirado', () => {
    expect(certificateStatus({ expiresAt: PAST, revokedAt: REVOKED_AT }, false, NOW)).toBe('INVALID_SIGNATURE');
  });
});

describe('resolveCertificate (fonte única do status)', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const key = { keyId: 'skp-test', publicKey };
  const issuedAt = new Date('2026-06-01T12:00:00.000Z');
  const payload = buildPayload({
    code: 'SKP-AB12-CD34',
    name: 'Ana Souza',
    track: 'AI_ENGINEER',
    scores: { theory: 80, challenge: 90, defense: 75, final: 82 },
    issuedAt,
    repoUrl: 'https://github.com/ana/skillproof-abc',
    finalSha: 'a'.repeat(40),
  });
  const canonical = canonicalize(payload);
  const stored = { code: 'SKP-AB12-CD34', payload, payloadHash: hashPayload(canonical), signature: signPayload(canonical, privateKey), keyId: 'skp-test' };
  const SIGNED_EXPIRY = new Date('2028-06-01T12:00:00.000Z');
  const BEFORE = new Date('2027-01-01T00:00:00Z');
  const AFTER = new Date('2028-07-01T00:00:00Z');

  it('a validade vem do payload assinado', () => {
    const resolved = resolveCertificate({ ...stored, expiresAt: SIGNED_EXPIRY, revokedAt: null }, key, BEFORE);

    expect(resolved).toMatchObject({ status: 'VALID', displayStatus: 'VALID', expiresAt: SIGNED_EXPIRY });
    expect(resolveCertificate({ ...stored, expiresAt: SIGNED_EXPIRY, revokedAt: null }, key, AFTER).status).toBe('EXPIRED');
  });

  it('coluna adiantada para o passado não vence o payload assinado', () => {
    const resolved = resolveCertificate({ ...stored, expiresAt: new Date('2026-07-01T00:00:00Z'), revokedAt: null }, key, BEFORE);

    expect(resolved).toMatchObject({ status: 'VALID', expiresAt: SIGNED_EXPIRY });
  });

  it('coluna estendida para o futuro não ressuscita um certificado expirado no payload', () => {
    const resolved = resolveCertificate({ ...stored, expiresAt: new Date('2099-01-01T00:00:00Z'), revokedAt: null }, key, AFTER);

    expect(resolved).toMatchObject({ status: 'EXPIRED', displayStatus: 'EXPIRED', expiresAt: SIGNED_EXPIRY });
  });

  it('a revogação vem da coluna e vence a validade', () => {
    const resolved = resolveCertificate({ ...stored, expiresAt: SIGNED_EXPIRY, revokedAt: new Date('2026-12-20T10:00:00Z') }, key, AFTER);

    expect(resolved.status).toBe('REVOKED');
    expect(resolved.displayStatus).toBe('REVOKED');
  });

  it('assinatura inválida vira INVALID_SIGNATURE e cai na coluna só para a validade', () => {
    const column = new Date('2030-01-01T00:00:00Z');
    const resolved = resolveCertificate({ ...stored, payload: { ...payload, name: 'Outra' }, expiresAt: column, revokedAt: null }, key, BEFORE);

    expect(resolved).toMatchObject({ signed: null, status: 'INVALID_SIGNATURE', displayStatus: 'VALID', expiresAt: column });
  });
});
