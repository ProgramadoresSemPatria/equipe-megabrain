/** Decodifica um destino do ToUnicode (UTF-16BE em hexadecimal, às vezes com espaços, como `<0066 0069>`). */
const utf16 = (hex: string) => Buffer.from(hex.replace(/\s/g, ''), 'hex').swap16().toString('utf16le');

/** Lê o ToUnicode de uma fonte do pdfkit (`beginbfrange` com lista de destinos, como o pdfkit escreve): glifo → texto. */
function glyphMap(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const [, start, list] of cmap.matchAll(/<([0-9a-f]+)>\s*<[0-9a-f]+>\s*\[([^\]]*)\]/gi)) {
    [...list!.matchAll(/<([0-9a-f\s]+)>/gi)].forEach(([, hex], i) => map.set(parseInt(start!, 16) + i, utf16(hex!)));
  }
  return map;
}

const objectBody = (source: string, id: string) => new RegExp(`(?:^|\\n)${id} 0 obj\\n([\\s\\S]*?)\\nendobj`).exec(source)?.[1] ?? '';

/**
 * Texto de um PDF do pdfkit sem compressão. As fontes são TrueType embutidas (Identity-H): cada string de
 * TJ/Tj é uma lista de glifos de 2 bytes, e o ToUnicode de cada fonte devolve o texto. O nome da fonte
 * (`/F2 14 Tf`) aponta para o objeto da fonte nos recursos da página.
 */
export function pdfTextLines(pdf: Buffer): string[] {
  const source = pdf.toString('latin1');
  const fonts = new Map<string, Map<number, string>>();
  for (const [, name, id] of source.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const toUnicode = /\/ToUnicode (\d+) 0 R/.exec(objectBody(source, id!))?.[1];
    if (toUnicode) fonts.set(name!, glyphMap(objectBody(source, toUnicode)));
  }
  let current = new Map<number, string>();
  const lines: string[] = [];
  const decode = (chunk: string) =>
    [...chunk.matchAll(/<([0-9a-f]*)>/gi)]
      .map(([, hex]) => (hex!.match(/.{4}/g) ?? []).map((glyph) => current.get(parseInt(glyph, 16)) ?? '').join(''))
      .join('');
  for (const m of source.matchAll(/\/(F\d+) [\d.]+ Tf|\[([^\]]*)\]\s*TJ|(<[0-9a-f]*>)\s*Tj/g)) {
    if (m[1]) current = fonts.get(m[1]) ?? new Map();
    else lines.push(decode(m[2] ?? m[3]!));
  }
  return lines;
}

export const pdfPageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
export const pdfImageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length;
