import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../common/domain-error';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { PrismaService } from '../prisma/prisma.service';
import { verifyUrl } from './domain/payload';
import { resolveCertificate } from './domain/status';
import { SigningKeyService } from './signing-key.service';

/** Certificado do usuário logado para a tela "Meu certificado" (CERT-01, CERT-04). */
@Injectable()
export class MyCertificateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: SigningKeyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async mine(userId: string, now = new Date()) {
    // Um usuário pode ter mais de uma tentativa aprovada ao longo do tempo: vale o certificado emitido por último.
    const cert = await this.prisma.certificate.findFirst({ where: { attempt: { userId } }, orderBy: { issuedAt: 'desc' } });
    if (!cert) throw new DomainError(404, 'CERTIFICATE_NOT_FOUND', 'Certificado não encontrado');

    // Mesma regra da verificação pública: o conteúdo vem do payload assinado, nunca das colunas do banco.
    const { signed, status } = resolveCertificate(cert, this.keys, now);
    // `CertificateStatus` não tem "assinatura inválida": um certificado adulterado ou de outra chave é falha interna (500), não dado a exibir.
    if (!signed || status === 'INVALID_SIGNATURE') throw new Error(`Assinatura do certificado ${cert.code} não confere`);

    return {
      code: signed.code,
      track: signed.track,
      name: signed.name,
      status,
      issuedAt: signed.issuedAt,
      expiresAt: signed.expiresAt,
      finalScore: signed.scores.final,
      stageScores: { theory: signed.scores.theory, challenge: signed.scores.challenge, defense: signed.scores.defense },
      repoUrl: signed.repoUrl,
      finalSha: signed.finalSha,
      verifyUrl: verifyUrl(this.config.frontendOrigin, signed.code),
      pdfUrl: `/v1/certificates/${signed.code}/pdf`,
    };
  }
}
