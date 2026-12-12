import { describe, expect, it } from 'vitest';
import { attemptRoute } from './attempt-route';

describe('attemptRoute', () => {
  it.each([
    ['THEORY', '/attempt/theory'],
    ['CHALLENGE', '/attempt/challenge'],
    ['ANALYZING', '/attempt/analysis'],
    ['DEFENSE', '/attempt/defense'],
    ['EVALUATING', '/attempt/defense'],
    ['APPROVED', '/attempt/result'],
    ['FAILED', '/attempt/result'],
  ] as const)('%s vai para %s', (status, href) => {
    expect(attemptRoute(status, null)).toBe(href);
  });

  it.each([
    ['CHALLENGE', '/attempt/challenge'],
    ['ANALYZING', '/attempt/analysis'],
    ['DEFENSE', '/attempt/defense'],
    ['EVALUATING', '/attempt/defense'],
  ] as const)('PAUSED com pausedFrom %s vai para %s', (pausedFrom, href) => {
    expect(attemptRoute('PAUSED', pausedFrom)).toBe(href);
  });

  it('PAUSED sem origem válida cai na análise, que reencaminha', () => {
    expect(attemptRoute('PAUSED', null)).toBe('/attempt/analysis');
    expect(attemptRoute('PAUSED', 'PAUSED')).toBe('/attempt/analysis');
  });
});
