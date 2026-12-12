import { Module } from '@nestjs/common';
import { AiClientModule } from '../ai-client/ai-client.module';
import { AuthModule } from '../auth/auth.module';
import { GithubCodeSource } from '../github/github-code-source';
import { GithubModule } from '../github/github.module';
import { JobsModule } from '../jobs/jobs.module';
import { AnalysisController } from './analysis.controller';
import { AnalysisJob } from './analysis.job';
import { AnalysisService } from './analysis.service';
import { CHALLENGE_CODE_SOURCE } from './challenge-code-source';
import { CodeFilesService } from './code-files.service';

@Module({
  imports: [AuthModule, JobsModule, AiClientModule, GithubModule],
  controllers: [AnalysisController],
  providers: [AnalysisService, AnalysisJob, CodeFilesService, { provide: CHALLENGE_CODE_SOURCE, useExisting: GithubCodeSource }],
  exports: [AnalysisService, CodeFilesService],
})
export class ReviewModule {}
