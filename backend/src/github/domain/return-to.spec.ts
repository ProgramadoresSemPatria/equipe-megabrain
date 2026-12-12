import { describe, expect, it } from 'vitest';
import { parseReturnTo } from './return-to';

describe('parseReturnTo', () => {
  it.each(['/dashboard', '/tracks', '/attempt/challenge'])('aceita %s', (path) => {
    expect(parseReturnTo(path)).toBe(path);
  });

  it.each([
    'https://evil.com',
    'http://localhost:3000/dashboard',
    '//evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    '/dashboard/',
    '/dashboard?x=1',
    '/dashboard#x',
    '/dashboard/../admin',
    '/DASHBOARD',
    ' /dashboard',
    '/dashboard\n',
    '/dashboard%0d%0a',
    'javascript:alert(1)',
    '/admin',
    '',
  ])('recusa %j', (value) => {
    expect(parseReturnTo(value)).toBeUndefined();
  });

  it('recusa valores que não são texto', () => {
    expect(parseReturnTo(undefined)).toBeUndefined();
    expect(parseReturnTo(['/dashboard'])).toBeUndefined();
    expect(parseReturnTo({ 0: '/dashboard' })).toBeUndefined();
  });
});
