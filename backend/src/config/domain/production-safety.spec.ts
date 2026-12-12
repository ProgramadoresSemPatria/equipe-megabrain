import { describe, expect, it } from 'vitest';
import { DEV_CERT_SIGNING_KEY, assertProductionSafe } from './production-safety';

const SHORT_SECRET = 'x';
const LONG_SECRET = 'a'.repeat(32);

describe('assertProductionSafe', () => {
  it('aceita COOKIE_SECURE=false, HTTP e segredo curto fora de produção', () => {
    expect(() => assertProductionSafe(undefined, false, 'http://localhost:3000', SHORT_SECRET)).not.toThrow();
  });

  it('recusa COOKIE_SECURE=false em produção', () => {
    expect(() => assertProductionSafe('production', false, 'https://app.skillproof.dev', LONG_SECRET)).toThrow(/COOKIE_SECURE/);
  });

  it('recusa FRONTEND_ORIGIN em HTTP em produção', () => {
    expect(() => assertProductionSafe('production', true, 'http://app.skillproof.dev', LONG_SECRET)).toThrow(/FRONTEND_ORIGIN/);
  });

  it('recusa JWT_SECRET com menos de 32 caracteres em produção', () => {
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', SHORT_SECRET)).toThrow(/JWT_SECRET/);
  });

  it('aceita JWT_SECRET com exatamente 32 caracteres em produção', () => {
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', LONG_SECRET)).not.toThrow();
  });

  it('aceita HTTPS, COOKIE_SECURE=true e segredo longo em produção', () => {
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', LONG_SECRET)).not.toThrow();
  });

  it('CERT-01 recusa a chave de assinatura de dev do repositório em produção', () => {
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', LONG_SECRET, DEV_CERT_SIGNING_KEY)).toThrow(/CERT_SIGNING_KEY/);
  });

  it('CERT-01 aceita outra chave de assinatura em produção e a de dev fora dela', () => {
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', LONG_SECRET, 'outra-chave')).not.toThrow();
    expect(() => assertProductionSafe(undefined, false, 'http://localhost:3000', SHORT_SECRET, DEV_CERT_SIGNING_KEY)).not.toThrow();
  });

  it('CHAL-04 recusa PUBLIC_API_URL em localhost em produção e aceita uma URL pública', () => {
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', LONG_SECRET, undefined, 'http://localhost:3001')).toThrow(/PUBLIC_API_URL/);
    expect(() => assertProductionSafe('production', true, 'https://app.skillproof.dev', LONG_SECRET, undefined, 'https://api.skillproof.dev')).not.toThrow();
  });

  it('CHAL-04 aceita PUBLIC_API_URL em localhost fora de produção', () => {
    expect(() => assertProductionSafe(undefined, false, 'http://localhost:3000', SHORT_SECRET, undefined, 'http://localhost:3001')).not.toThrow();
  });
});
