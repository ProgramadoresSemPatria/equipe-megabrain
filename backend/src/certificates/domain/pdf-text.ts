import type { Locale } from '../../review/domain/review';

const TEXT = {
  pt: {
    title: 'Certificado de Competência',
    revoked: 'REVOGADO',
    certifies: 'Certificamos que',
    passed: 'foi aprovado(a) na certificação da trilha',
    finalScore: 'Nota final',
    stages: 'Nota por etapa',
    theory: 'Teoria',
    challenge: 'Desafio de código',
    defense: 'Defesa oral',
    issuedAt: 'Emitido em',
    validUntil: 'Válido até',
    finalSha: 'SHA final avaliado',
    code: 'Código',
    verify: 'Verifique a autenticidade em',
  },
  en: {
    title: 'Certificate of Competence',
    revoked: 'REVOKED',
    certifies: 'This certifies that',
    passed: 'passed the certification for the track',
    finalScore: 'Final score',
    stages: 'Score per stage',
    theory: 'Theory',
    challenge: 'Code challenge',
    defense: 'Oral defense',
    issuedAt: 'Issued on',
    validUntil: 'Valid until',
    finalSha: 'Evaluated final SHA',
    code: 'Code',
    verify: 'Verify authenticity at',
  },
} as const;

const TRACK_NAMES: Record<string, string> = { AI_ENGINEER: 'AI Engineer', FULL_STACK: 'Full Stack', DATA_ENGINEER: 'Data Engineer' };

export const pdfText = (locale: Locale) => TEXT[locale];

export const trackName = (track: string) => TRACK_NAMES[track] ?? track;

/** Data do PDF no idioma do pedido, sempre em UTC para não mudar com o fuso do servidor. */
export const pdfDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso));

/** Caractere exibido no lugar de quem a fonte do PDF não cobre (CJK, emoji): só na exibição, o payload assinado não muda. */
export const MISSING_GLYPH = '?';

/** Troca cada ponto de código sem glifo na fonte por `MISSING_GLYPH`, em vez de deixar o PDF mostrar lixo. */
export const replaceMissingGlyphs = (text: string, hasGlyph: (codePoint: number) => boolean) =>
  Array.from(text, (char) => (hasGlyph(char.codePointAt(0)!) ? char : MISSING_GLYPH)).join('');
