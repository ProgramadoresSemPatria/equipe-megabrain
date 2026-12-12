import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildPayload } from './payload';
import { signedPayloadOf } from './signed-payload';
import { canonicalize, hashPayload, signPayload } from './signing';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const key = { keyId: 'skp-test', publicKey };

const payload = buildPayload({
  code: 'SKP-AB12-CD34',
  name: 'Ana Souza',
  track: 'AI_ENGINEER',
  scores: { theory: 80, challenge: 90, defense: 75, final: 82 },
  issuedAt: new Date('2026-06-01T12:00:00.000Z'),
  repoUrl: 'https://github.com/ana/skillproof-abc',
  finalSha: 'a'.repeat(40),
});

const stored = (data = payload) => {
  const canonical = canonicalize(data);
  return { code: 'SKP-AB12-CD34', payload: data, payloadHash: hashPayload(canonical), signature: signPayload(canonical, privateKey), keyId: 'skp-test' };
};

describe('signedPayloadOf', () => {
  it('VER-02 devolve o payload quando hash, assinatura e código conferem', () => {
    expect(signedPayloadOf(stored(), key)).toMatchObject({ code: 'SKP-AB12-CD34', name: 'Ana Souza' });
  });

  it('VER-03 devolve null se o payload foi alterado depois de assinado', () => {
    expect(signedPayloadOf({ ...stored(), payload: { ...payload, name: 'Outra Pessoa' } }, key)).toBeNull();
  });

  it('VER-03 devolve null se a chave de assinatura é outra', () => {
    expect(signedPayloadOf({ ...stored(), keyId: 'skp-antiga' }, key)).toBeNull();
  });

  it('VER-03 devolve null se o payload assinado é de outro certificado', () => {
    expect(signedPayloadOf({ ...stored(), code: 'SKP-ZZZZ-ZZZZ' }, key)).toBeNull();
  });

  it('VER-03 devolve null se o payload está fora do formato', () => {
    expect(signedPayloadOf(stored({ code: 'SKP-AB12-CD34' } as never), key)).toBeNull();
  });
});
