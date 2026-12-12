import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GithubModule } from '../github/github.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { ReviewModule } from '../review/review.module';
import { JobsModule } from '../jobs/jobs.module';
import { CloseJob } from './close.job';
import { ChallengeController } from './challenge.controller';
import { ChallengeService } from './challenge.service';
import { EvaluateStepJob } from './evaluate-step.job';
import { PipelineTimeoutJob } from './pipeline-timeout.job';
import { ProvisionJob } from './provision.job';
import { RecordPipelineJob } from './record-pipeline.job';

@Module({
  imports: [AuthModule, JobsModule, GithubModule, IntegrityModule, ReviewModule],
  controllers: [ChallengeController],
  providers: [ChallengeService, ProvisionJob, EvaluateStepJob, PipelineTimeoutJob, RecordPipelineJob, CloseJob],
  exports: [ChallengeService],
})
export class ChallengeModule {}
