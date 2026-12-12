import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { defaultBranchSha, repoOf, verifySignature } from './push';

const sha = 'a'.repeat(40);
const body = Buffer.from('{"after":"x"}');
const sign = (secret: string, raw: Buffer) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;

describe('T38 webhook de push: assinatura e payload (CHAL-08)', () => {
  it('CHAL-08 aceita a assinatura HMAC-SHA256 do corpo cru com o segredo do repositório', () => {
    expect(verifySignature('s3cret', body, sign('s3cret', body))).toBe(true);
  });

  it('CHAL-08 recusa segredo errado, corpo alterado, formato inválido e cabeçalho ausente', () => {
    expect(verifySignature('s3cret', body, sign('outro', body))).toBe(false);
    expect(verifySignature('s3cret', Buffer.from('{"after":"y"}'), sign('s3cret', body))).toBe(false);
    expect(verifySignature('s3cret', body, 'sha1=abc')).toBe(false);
    expect(verifySignature('s3cret', body, `sha256=${'g'.repeat(64)}`)).toBe(false);
    expect(verifySignature('s3cret', body, undefined)).toBe(false);
  });

  it('CHAL-08 só o push na branch padrão, com SHA real, vira registro', () => {
    const push = { ref: 'refs/heads/main', after: sha, repository: { default_branch: 'main' } };

    expect(defaultBranchSha(push)).toBe(sha);
    expect(defaultBranchSha({ ...push, ref: 'refs/heads/dev' })).toBeNull();
    expect(defaultBranchSha({ ...push, ref: 'refs/tags/main' })).toBeNull();
    expect(defaultBranchSha({ ...push, deleted: true, after: '0'.repeat(40) })).toBeNull();
    expect(defaultBranchSha({ ...push, after: 'abc' })).toBeNull();
    expect(defaultBranchSha({ ...push, repository: {} })).toBeNull();
  });

  it('CHAL-08 lê dono e nome do repositório do payload', () => {
    expect(repoOf({ repository: { full_name: 'ana/skillproof-x' } })).toEqual({ owner: 'ana', name: 'skillproof-x' });
    expect(repoOf({ repository: { full_name: 'sem-barra' } })).toBeNull();
    expect(repoOf({ repository: { full_name: 'a/b/c' } })).toBeNull();
    expect(repoOf(undefined)).toBeNull();
  });
});
