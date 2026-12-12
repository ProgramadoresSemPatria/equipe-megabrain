import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import QRCode from 'qrcode';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { canonicalize, hashPayload, signPayload } from '../src/certificates/domain/signing';
import { signedPayloadOf } from '../src/certificates/domain/signed-payload';
import { IssueService } from '../src/certificates/issue.service';
import { SigningKeyService } from '../src/certificates/signing-key.service';
import { createApp } from '../src/create-app';
import { FINAL_SHA, resetDb, seedDefense, signupSession } from './support/helpers';
import { pdfImageCount, pdfPageCount, pdfTextLines } from './support/pdf';

const cookiesOf = (res: request.Response) => (res.get('Set-Cookie') ?? []).map((c) => c.split(';')[0]).join('; ');
const binary = (res: request.Response, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

describe('T55 PDF do certificado', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let ownerCookie: string;
  let otherCookie: string;
  let adminCookie: string;
  let code: string;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    await resetDb(prisma);
    const server = app.getHttpServer();
    // Um cadastro por papel: o limite de login por IP barra um por teste.
    ownerCookie = cookiesOf(await signupSession(app, { name: 'Ana Ribeiro', email: 'ana@example.com', password: 'correct-horse-9' }));
    otherCookie = cookiesOf(await signupSession(app, { name: 'Bia', email: 'bia@example.com', password: 'correct-horse-9' }));
    await signupSession(app, { name: 'Admin', email: 'admin@example.com', password: 'correct-horse-9' });
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    adminCookie = cookiesOf(await request(server).post('/v1/auth/login').send({ email: 'admin@example.com', password: 'correct-horse-9' }));
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    const { attempt } = await seedDefense(prisma, owner.id, { attempt: { status: 'APPROVED', defenseScore: 86, finalScore: 83 } });
    await app.get(IssueService).issue({ attemptId: attempt.id });
    code = (await prisma.certificate.findUniqueOrThrow({ where: { attemptId: attempt.id } })).code;
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await resetDb(prisma);
    await app.close();
    await prisma.$disconnect();
  });

  const download = (lang: string | undefined, cookie = ownerCookie, path = code) => {
    const req = request(app.getHttpServer()).get(`/v1/certificates/${path}/pdf`).set('Cookie', cookie).buffer(true).parse(binary);
    return lang ? req.set('Accept-Language', lang) : req;
  };

  it('CERT-04 o PDF tem uma página com nome, trilha, datas, nota final, nota de cada etapa, SHA final e código', async () => {
    const res = await download('pt-BR');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain(`skillproof-${code}.pdf`);
    const pdf = res.body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfPageCount(pdf)).toBe(1);
    const cert = await prisma.certificate.findUniqueOrThrow({ where: { code } });
    const text = pdfTextLines(pdf).join('\n');
    expect(text).toContain('Ana Ribeiro');
    expect(text).toContain('AI Engineer');
    expect(text).toContain('Nota final: 83');
    expect(text).toContain('Teoria: 87');
    expect(text).toContain('Desafio de código: 78');
    expect(text).toContain('Defesa oral: 86');
    expect(text).toContain(`Emitido em: ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(cert.issuedAt)}`);
    expect(text).toContain(`Válido até: ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(cert.expiresAt)}`);
    expect(text).toContain(`SHA final avaliado: ${FINAL_SHA}`);
    expect(text).toContain(`Código: ${code}`);
  });

  it('CERT-04 o PDF tem dados pessoais: Cache-Control private, no-store', async () => {
    expect((await download('pt')).headers['cache-control']).toBe('private, no-store');
  });

  it('CERT-04 o QR code embutido aponta para /verify/<código>', async () => {
    const toBuffer = vi.spyOn(QRCode, 'toBuffer');

    const res = await download('en');

    expect(toBuffer.mock.calls[0]![0]).toBe(`http://localhost:3000/verify/${code}`);
    expect(pdfImageCount(res.body as Buffer)).toBeGreaterThanOrEqual(1);
    expect(pdfTextLines(res.body as Buffer).join('\n')).toContain(`http://localhost:3000/verify/${code}`);
  });

  it('I18N-01 Accept-Language pt gera o PDF em português', async () => {
    const text = pdfTextLines((await download('pt-BR')).body as Buffer).join('\n');

    expect(text).toContain('Certificado de Competência');
    expect(text).not.toContain('Certificate of Competence');
  });

  it('I18N-02 qualquer outro idioma, ou nenhum, gera o PDF em inglês', async () => {
    for (const lang of ['en-US', 'fr-FR', undefined]) {
      const text = pdfTextLines((await download(lang)).body as Buffer).join('\n');
      expect(text).toContain('Certificate of Competence');
      expect(text).toContain('Final score: 83');
    }
  });

  it('CERT-04 outro usuário não baixa o PDF (403) e quem não está logado recebe 401', async () => {
    expect((await download('pt', otherCookie)).status).toBe(403);
    expect((await request(app.getHttpServer()).get(`/v1/certificates/${code}/pdf`)).status).toBe(401);
  });

  it('CERT-04 um admin baixa o PDF de qualquer certificado', async () => {
    expect((await download('pt', adminCookie)).status).toBe(200);
  });

  it('CERT-04 admin rebaixado perde o acesso ao PDF alheio mesmo com o JWT antigo', async () => {
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'USER' } });
    try {
      expect((await download('pt', adminCookie)).status).toBe(403);
    } finally {
      await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'ADMIN' } });
    }
  });

  describe('B3 status no PDF', () => {
    const textOf = async (lang: string) => pdfTextLines((await download(lang)).body as Buffer).join('\n');
    const restore = async () => {
      const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
      return () => prisma.certificate.update({ where: { code }, data: { payload: original.payload as object, payloadHash: original.payloadHash, signature: original.signature, expiresAt: original.expiresAt, revokedAt: null, revokeReason: null } });
    };

    it('ADM-03 certificado válido sai sem a marca de revogado, em pt e em en', async () => {
      expect(await textOf('pt')).not.toContain('REVOGADO');
      expect(await textOf('en')).not.toContain('REVOKED');
    });

    it('ADM-03 certificado revogado sai com a marca REVOGADO (en: REVOKED) e mantém os dados e o QR', async () => {
      const undo = await restore();
      await prisma.certificate.update({ where: { code }, data: { revokedAt: new Date(), revokeReason: 'Defesa feita por outra pessoa.' } });
      try {
        const pt = await download('pt');
        const ptText = pdfTextLines(pt.body as Buffer).join('\n');
        expect(pt.status).toBe(200);
        expect(ptText).toContain('REVOGADO');
        expect(ptText).toContain('Ana Ribeiro');
        expect(ptText).toContain('Nota final: 83');
        expect(ptText).toContain(`http://localhost:3000/verify/${code}`);
        expect(pdfImageCount(pt.body as Buffer)).toBeGreaterThanOrEqual(1);
        expect(pdfPageCount(pt.body as Buffer)).toBe(1);
        expect(ptText).not.toContain('Defesa feita por outra pessoa');

        const enText = await textOf('en');
        expect(enText).toContain('REVOKED');
        expect(enText).not.toContain('REVOGADO');
      } finally {
        await undo();
      }
    });

    it('VER-12 certificado expirado sai como o válido: sem marca, com "Válido até"', async () => {
      const undo = await restore();
      const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
      const expiresAt = new Date(Date.now() - 1000);
      const payload = { ...(original.payload as object), expiresAt: expiresAt.toISOString() };
      const canonical = canonicalize(payload as never);
      await prisma.certificate.update({ where: { code }, data: { payload, payloadHash: hashPayload(canonical), signature: signPayload(canonical, app.get(SigningKeyService).privateKey), expiresAt } });
      try {
        const text = await textOf('pt');
        expect(text).not.toContain('REVOGADO');
        expect(text).toContain(`Válido até: ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(expiresAt)}`);

        // Revogado vence expirado (mesma precedência da verificação pública).
        await prisma.certificate.update({ where: { code }, data: { revokedAt: new Date(), revokeReason: 'x' } });
        expect(await textOf('pt')).toContain('REVOGADO');
      } finally {
        await undo();
      }
    });

    it('VER-03 payload adulterado no banco: erro interno, nunca um PDF com o dado adulterado', async () => {
      const undo = await restore();
      const original = await prisma.certificate.findUniqueOrThrow({ where: { code } });
      await prisma.certificate.update({ where: { code }, data: { payload: { ...(original.payload as object), name: 'Outra Pessoa' } } });
      try {
        const res = await download('pt');
        expect(res.status).toBe(500);
        expect(res.headers['content-type']).not.toBe('application/pdf');
      } finally {
        await undo();
      }
    });
  });

  describe('B4 fonte Unicode', () => {
    let unicodeCookie: string;
    let unicodeCode: string;
    const NAME = 'José Ωmega Иван 山田 😀';

    beforeAll(async () => {
      unicodeCookie = cookiesOf(await signupSession(app, { name: NAME, email: 'unicode@example.com', password: 'correct-horse-9' }));
      const user = await prisma.user.findUniqueOrThrow({ where: { email: 'unicode@example.com' } });
      const { attempt } = await seedDefense(prisma, user.id, { attempt: { status: 'APPROVED', defenseScore: 86, finalScore: 83 } });
      await app.get(IssueService).issue({ attemptId: attempt.id });
      unicodeCode = (await prisma.certificate.findUniqueOrThrow({ where: { attemptId: attempt.id } })).code;
    });

    it('nome com acento, grego e cirílico sai legível no PDF, não como lixo', async () => {
      const text = pdfTextLines((await download('pt', unicodeCookie, unicodeCode)).body as Buffer).join('\n');

      expect(text).toContain('José Ωmega Иван');
    });

    it('caractere que a fonte não cobre (CJK, emoji) sai como "?", um por caractere', async () => {
      const text = pdfTextLines((await download('pt', unicodeCookie, unicodeCode)).body as Buffer).join('\n');

      expect(text).toContain('José Ωmega Иван ?? ?');
      expect(text).not.toContain('山');
      expect(text).not.toContain('😀');
    });

    it('a substituição é só de exibição: o payload assinado e o hash guardam o nome original', async () => {
      await download('pt', unicodeCookie, unicodeCode);

      const cert = await prisma.certificate.findUniqueOrThrow({ where: { code: unicodeCode } });
      expect((cert.payload as { name: string }).name).toBe(NAME);
      // A assinatura e o hash seguem conferindo sobre o nome original.
      expect(signedPayloadOf(cert, app.get(SigningKeyService))?.name).toBe(NAME);
    });
  });

  it('CERT-04 código inexistente ou fora do formato é 404 CERTIFICATE_NOT_FOUND', async () => {
    for (const missing of ['SKP-0000-0000', 'invalido']) {
      const res = await download('pt', ownerCookie, missing);
      expect(res.status).toBe(404);
    }
  });
});
