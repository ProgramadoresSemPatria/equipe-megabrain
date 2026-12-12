import { describe, expect, it } from 'vitest';
import { isLoopbackUrl } from './public-url';

describe('isLoopbackUrl', () => {
  it.each(['http://localhost:3001', 'http://LOCALHOST', 'http://api.localhost:3001', 'http://127.0.0.1:3001', 'http://127.1.2.3', 'http://[::1]:3001'])('%s é loopback', (url) => {
    expect(isLoopbackUrl(url)).toBe(true);
  });

  it.each(['https://api.skillproof.dev', 'https://abc.trycloudflare.com', 'https://localhost.example.com', 'http://10.0.0.5:3001', 'não é url'])('%s não é loopback', (url) => {
    expect(isLoopbackUrl(url)).toBe(false);
  });
});
