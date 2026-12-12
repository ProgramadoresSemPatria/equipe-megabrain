import { describe, expect, it } from 'vitest';
import { concentration, finalShaOf } from './close';

const at = (s: string) => new Date(`2026-12-12T${s}Z`);

describe('T41 encerrar o desafio: SHA final e commit concentrado (CHAL-17, INT-02)', () => {
  it('INT-02 um commit com 81% das linhas gera o sinal', () => {
    expect(concentration([81, 10, 9])).toEqual({ percent: 81, concentrated: true });
  });

  it('INT-02 um commit com exatamente 80% não gera o sinal', () => {
    expect(concentration([80, 10, 10])).toEqual({ percent: 80, concentrated: false });
  });

  it('INT-02 sem linhas alteradas, ou com um commit só de 100%, trata cada caso sem dividir por zero', () => {
    expect(concentration([])).toEqual({ percent: 0, concentrated: false });
    expect(concentration([0, 0])).toEqual({ percent: 0, concentrated: false });
    expect(concentration([42])).toEqual({ percent: 100, concentrated: true });
  });

  it('CHAL-17 o SHA final é o do último push dentro do prazo, ignorando os de fora', () => {
    const pushes = [
      { sha: 'a', afterDeadline: false, receivedAt: at('14:10:00') },
      { sha: 'c', afterDeadline: true, receivedAt: at('15:30:00') },
      { sha: 'b', afterDeadline: false, receivedAt: at('14:50:00') },
    ];

    expect(finalShaOf(pushes, 'x')).toBe('b');
  });

  it('CHAL-21 sem push registrado, vale o SHA do último envio aceito; sem ele, não há SHA final', () => {
    expect(finalShaOf([], 'x')).toBe('x');
    expect(finalShaOf([{ sha: 'c', afterDeadline: true, receivedAt: at('15:30:00') }], 'x')).toBe('x');
    expect(finalShaOf([], null)).toBeNull();
  });
});
