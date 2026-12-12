import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AdminModule } from './admin/admin.module';
import { AttemptsModule } from './attempts/attempts.module';
import { AuthModule } from './auth/auth.module';
import { CertificatesModule } from './certificates/certificates.module';
import { ChallengeModule } from './challenge/challenge.module';
import { ConfigController } from './config/config.controller';
import { ConfigModule } from './config/config.module';
import { DefenseModule } from './defense/defense.module';
import { GithubModule } from './github/github.module';
import { HealthModule } from './health/health.module';
import { IntegrityModule } from './integrity/integrity.module';
import { JobsModule } from './jobs/jobs.module';
import { PrismaModule } from './prisma/prisma.module';
import { ResultsModule } from './results/results.module';
import { ReviewModule } from './review/review.module';
import { TheoryModule } from './theory/theory.module';
import { VerificationModule } from './verification/verification.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [ConfigModule, PrismaModule, HealthModule, AuthModule, GithubModule, JobsModule, AttemptsModule, IntegrityModule, TheoryModule, ChallengeModule, ReviewModule, DefenseModule, ResultsModule, CertificatesModule, VerificationModule, WebhooksModule, AdminModule, ScheduleModule.forRoot()],
  // Fora do ConfigModule: o controller injeta APP_CONFIG, que vem de config.module (evita import circular).
  controllers: [ConfigController],
})
export class AppModule {}
