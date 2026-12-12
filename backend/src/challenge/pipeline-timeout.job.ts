import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { JobsService } from '../jobs/jobs.service';
import { CHALLENGE_PIPELINE_TIMEOUT_QUEUE } from '../jobs/queues';
import { EvaluateStepJob, type EvaluateStepJobData } from './evaluate-step.job';

/**
 * CHAL-24: 10 min depois do push, um envio sem run de `grade.yml` vira "Pipeline não encontrado". É a mesma
 * avaliação do envio (o `judgeSubmission` decide pelo relógio), agendada para o instante em que o prazo do pipeline vence.
 */
@Injectable()
export class PipelineTimeoutJob implements OnApplicationBootstrap {
  constructor(
    private readonly jobs: JobsService,
    private readonly evaluator: EvaluateStepJob,
  ) {}

  async onApplicationBootstrap() {
    await this.jobs.work<EvaluateStepJobData>(CHALLENGE_PIPELINE_TIMEOUT_QUEUE, 'GITHUB_UNAVAILABLE', (data) => this.evaluator.evaluate(data.submissionId), { pollingIntervalSeconds: 1 });
  }
}
