import { describe, expect, it } from 'vitest';
import { MISSING_GLYPH, pdfDate, pdfText, replaceMissingGlyphs, trackName } from './pdf-text';

describe('textos do PDF', () => {
  it('I18N-01 pt tem o mesmo conjunto de textos do en, todos preenchidos', () => {
    expect(Object.keys(pdfText('pt')).sort()).toEqual(Object.keys(pdfText('en')).sort());
    expect(Object.values(pdfText('pt')).every(Boolean)).toBe(true);
    expect(pdfText('pt').title).toBe('Certificado de Competência');
  });

  it('I18N-02 qualquer outro idioma cai no inglês e a data segue o idioma', () => {
    expect(pdfText('en').title).toBe('Certificate of Competence');
    expect(pdfDate('2026-12-12T23:44:00.000Z', 'pt')).toBe('12 de dezembro de 2026');
    expect(pdfDate('2026-12-12T23:44:00.000Z', 'en')).toBe('December 12, 2026');
  });

  it('CERT-04 mostra o nome legível da trilha', () => {
    expect(trackName('AI_ENGINEER')).toBe('AI Engineer');
  });

  it('B4 troca só os caracteres sem glifo por um fallback legível, por ponto de código', () => {
    const covered = (cp: number) => cp < 0x3000 && cp !== 0x2764;

    expect(replaceMissingGlyphs('José Ωmega Иван', covered)).toBe('José Ωmega Иван');
    expect(replaceMissingGlyphs('山田 Ana', covered)).toBe(`${MISSING_GLYPH}${MISSING_GLYPH} Ana`);
    // Emoji fora do plano básico é um ponto de código só (par substituto no JS): um fallback, não dois.
    expect(replaceMissingGlyphs('Ana 😀', (cp) => cp < 0x1f000)).toBe(`Ana ${MISSING_GLYPH}`);
    expect(replaceMissingGlyphs('', covered)).toBe('');
  });
});
