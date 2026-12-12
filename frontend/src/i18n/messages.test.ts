import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import pt from '../../messages/pt.json';

/** Caminhos de todas as chaves folha, no formato `Grupo.sub.chave`. */
function keyPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key));
}

describe('mensagens', () => {
  it('pt.json e en.json têm exatamente as mesmas chaves', () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(pt).sort());
  });
});
