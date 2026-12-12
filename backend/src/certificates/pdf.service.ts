import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { Locale } from '../review/domain/review';
import type { CertificatePayload } from './domain/payload';
import type { VerifiedCertificateStatus } from './domain/status';
import { pdfDate, pdfText, replaceMissingGlyphs, trackName } from './domain/pdf-text';

const MARGIN = 56;
const QR_SIZE = 110;
const BANNER_HEIGHT = 40;
const BANNER_COLOR = '#B00020'; // texto branco sobre ele: contraste de cerca de 7:1

// Noto Sans em subset (latim estendido, grego e cirílico), versionada em `backend/assets/fonts`. O caminho vale em `src/` e em `dist/`.
const FONT_DIR = join(__dirname, '../../assets/fonts');
const REGULAR = 'NotoSans';
const BOLD = 'NotoSans-Bold';

/** `doc._font` é interno do pdfkit, mas é a única forma de perguntar à fonte embutida se ela tem o glifo. */
const hasGlyph = (doc: PDFKit.PDFDocument) => {
  const font = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(codePoint: number): boolean } } })._font.font;
  return (codePoint: number) => font.hasGlyphForCodePoint(codePoint);
};

/** PDF de uma página do certificado (CERT-04), com QR code para a página pública de verificação. */
@Injectable()
export class PdfService {
  // Lê as fontes uma vez, na subida: fonte ausente derruba o boot, não o primeiro download.
  private readonly fonts = { regular: readFileSync(join(FONT_DIR, 'NotoSans-Regular.ttf')), bold: readFileSync(join(FONT_DIR, 'NotoSans-Bold.ttf')) };

  async render(payload: CertificatePayload, locale: Locale, verifyUrl: string, status: Exclude<VerifiedCertificateStatus, 'INVALID_SIGNATURE'>): Promise<Buffer> {
    const t = pdfText(locale);
    const qr = await QRCode.toBuffer(verifyUrl, { type: 'png', margin: 1, width: 330 });
    // Sem compressão: a página é pequena e o texto fica legível para quem inspeciona o arquivo (e para os testes).
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, compress: false, info: { Title: `SkillProof ${payload.code}`, Author: 'SkillProof' } });
    doc.registerFont(REGULAR, this.fonts.regular);
    doc.registerFont(BOLD, this.fonts.bold);
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    // Texto vindo do candidato: o que a fonte atual não cobre vira `?` só aqui, na exibição.
    const display = (text: string) => replaceMissingGlyphs(text, hasGlyph(doc));
    const width = doc.page.width - 2 * MARGIN;
    const line = (label: string, value: string) => doc.font(REGULAR).fontSize(11).fillColor('#111111').text(`${label}: ${value}`);

    // Revogado: faixa no topo, na margem acima do conteúdo, sem cobrir os dados nem o QR. Expirado sai como o válido ("Válido até" já mostra a validade).
    if (status === 'REVOKED') {
      doc.rect(0, 0, doc.page.width, BANNER_HEIGHT).fill(BANNER_COLOR);
      doc.font(BOLD).fontSize(20).fillColor('#FFFFFF').text(t.revoked, 0, (BANNER_HEIGHT - 20) / 2, { align: 'center', width: doc.page.width, lineBreak: false });
      doc.x = MARGIN;
      doc.y = MARGIN;
    }

    doc.font(BOLD).fontSize(14).fillColor('#555555').text('SKILLPROOF', { align: 'center' });
    doc.moveDown(0.5).fontSize(26).fillColor('#111111').text(t.title, { align: 'center', width });
    doc.moveDown(2).font(REGULAR).fontSize(12).fillColor('#444444').text(t.certifies, { align: 'center' });
    doc.moveDown(0.5).font(BOLD).fontSize(24).fillColor('#111111').text(display(payload.name), { align: 'center' });
    doc.moveDown(0.5).font(REGULAR).fontSize(12).fillColor('#444444').text(t.passed, { align: 'center' });
    doc.moveDown(0.3).font(BOLD).fontSize(18).fillColor('#111111').text(display(trackName(payload.track)), { align: 'center' });
    doc.moveDown(1.5).fontSize(30).text(`${t.finalScore}: ${payload.scores.final}`, { align: 'center' });

    doc.moveDown(2).fillColor('#111111').font(BOLD).fontSize(12).text(t.stages);
    doc.moveDown(0.3);
    line(t.theory, String(payload.scores.theory));
    line(t.challenge, String(payload.scores.challenge));
    line(t.defense, String(payload.scores.defense));

    doc.moveDown(1);
    line(t.issuedAt, pdfDate(payload.issuedAt, locale));
    line(t.validUntil, pdfDate(payload.expiresAt, locale));
    line(t.finalSha, payload.finalSha);
    line(t.code, payload.code);

    doc.moveDown(2);
    const top = doc.y;
    doc.image(qr, MARGIN, top, { width: QR_SIZE, height: QR_SIZE });
    doc.font(REGULAR).fontSize(10).fillColor('#444444').text(t.verify, MARGIN + QR_SIZE + 16, top + 30, { width: width - QR_SIZE - 16 });
    doc.font(BOLD).fillColor('#111111').text(verifyUrl, { width: width - QR_SIZE - 16 });

    doc.end();
    return done;
  }
}
