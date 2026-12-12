import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CertificatesController } from './certificates.controller';
import { JobsModule } from '../jobs/jobs.module';
import { IssueJob } from './issue.job';
import { IssueService } from './issue.service';
import { MyCertificateService } from './my-certificate.service';
import { PdfService } from './pdf.service';
import { SigningKeyController } from './signing-key.controller';
import { SigningKeyService } from './signing-key.service';

@Module({
  imports: [AuthModule, JobsModule],
  controllers: [SigningKeyController, CertificatesController],
  providers: [SigningKeyService, IssueService, IssueJob, MyCertificateService, PdfService],
  exports: [SigningKeyService],
})
export class CertificatesModule {}
