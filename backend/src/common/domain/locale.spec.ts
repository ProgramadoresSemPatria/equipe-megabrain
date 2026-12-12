import { describe, expect, it } from 'vitest';
import { resolveLocale } from './locale';

describe('resolveLocale (I18N-01, I18N-02)', () => {
  it('sem header, vazio ou só espaços cai em inglês', () => {
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(resolveLocale('  ')).toBe('en');
  });

  it('pt e variantes regionais são português, sem diferenciar maiúsculas', () => {
    expect(resolveLocale('pt')).toBe('pt');
    expect(resolveLocale('pt-BR')).toBe('pt');
    expect(resolveLocale('PT-br,en;q=0.8')).toBe('pt');
  });

  it('tags desconhecidas caem no padrão inglês', () => {
    expect(resolveLocale('fr-FR')).toBe('en');
    expect(resolveLocale('*')).toBe('en');
    expect(resolveLocale('fr,pt;q=0.5')).toBe('en');
  });

  it('vale o maior q, não a primeira tag', () => {
    expect(resolveLocale('pt;q=0.1,en;q=0.9')).toBe('en');
    expect(resolveLocale('en;q=0.2,pt;q=0.8')).toBe('pt');
    expect(resolveLocale('en;q=0.9, pt;q=1.0')).toBe('pt');
  });

  it('sem q vale 1 e o empate fica com a ordem do header', () => {
    expect(resolveLocale('en,pt')).toBe('en');
    expect(resolveLocale('pt,en')).toBe('pt');
    expect(resolveLocale('en;q=0.5,pt;q=0.5')).toBe('en');
    expect(resolveLocale('pt;q=0.7, en;q=0.7')).toBe('pt');
  });

  it('ignora q=0 e q inválido', () => {
    expect(resolveLocale('pt;q=0,en;q=0.1')).toBe('en');
    expect(resolveLocale('pt;q=0')).toBe('en');
    expect(resolveLocale('pt;q=abc,en;q=0.1')).toBe('en');
    expect(resolveLocale('en;q=0,pt;q=0.1')).toBe('pt');
  });

  it('aceita espaços ao redor de ; e =', () => {
    expect(resolveLocale('en ; q=0.2 , pt ; q=0.9')).toBe('pt');
  });
});
