import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { PgBoss, type SendOptions } from 'pg-boss';
import { APP_CONFIG } from '../config/config.module';
import { DEFAULT_RETRY_DELAYS_SECONDS, type AppConfig } from '../config/config';
import { PauseAttemptService } from './pause-attempt.service';

// REV-06: 1 execução + 3 retries com backoff 2 s/8 s/32 s. O backoff do pg-boss é base 2 com jitter, por isso o reenvio é manual.
export const RETRY_DELAYS_SECONDS = DEFAULT_RETRY_DELAYS_SECONDS;

/** Job de uma tentativa: falhas externas esgotadas pausam a tentativa em vez de reprová-la. */
export interface AttemptJob {
  attemptId: string;
  retry?: number;
}

export interface WorkOptions {
  retryDelaysSeconds?: number[];
  pollingIntervalSeconds?: number;
}

@Injectable()
export class JobsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(JobsService.name);
  private readonly boss: PgBoss;
  private readonly retryDelays: number[];

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly pauser: PauseAttemptService,
  ) {
    this.retryDelays = config.jobsRetryDelaysSeconds;
    this.boss = new PgBoss({ connectionString: config.jobsDatabaseUrl });
    this.boss.on('error', (error) => this.logger.error(error));
  }

  // Antes do onApplicationBootstrap dos módulos que registram filas.
  async onModuleInit() {
    await this.boss.start();
  }

  async onApplicationShutdown() {
    await this.boss.stop({ graceful: false });
  }

  /**
   * Registra a fila e o worker. Na última falha, ou na primeira que não vale repetir, pausa a
   * tentativa com um AdminAlert do tipo `alertKind` (ex.: AI_UNAVAILABLE) e deixa o job como falho.
   */
  async work<T extends AttemptJob>(queue: string, alertKind: string, handler: (data: T) => Promise<void>, options: WorkOptions = {}) {
    const delays = options.retryDelaysSeconds ?? this.retryDelays;
    await this.boss.createQueue(queue, { retryLimit: 0 });
    // createQueue não altera fila existente; zera o retry nativo de filas criadas antes do reenvio manual.
    await this.boss.updateQueue(queue, { retryLimit: 0 });
    const polling = options.pollingIntervalSeconds ? { pollingIntervalSeconds: options.pollingIntervalSeconds } : {};
    await this.boss.work<T>(queue, polling, async ([job]) => {
      if (!job) {
        return;
      }
      try {
        await handler(job.data);
      } catch (error) {
        const retry = job.data.retry ?? 0;
        // Erro com `retryable: false` (ex.: 413 do `ai`) pausa na hora: repetir o mesmo pedido não resolve.
        const retryable = (error as { retryable?: unknown } | null)?.retryable !== false;
        if (retryable && retry < delays.length) {
          await this.boss.send(queue, { ...job.data, retry: retry + 1 }, { startAfter: delays[retry]! });
        } else {
          // Falha que não é do serviço externo deste worker (ex.: envio do job seguinte) traz o próprio tipo de alerta.
          const own = (error as { alertKind?: unknown } | null)?.alertKind;
          await this.pauser.pause(job.data.attemptId, typeof own === 'string' ? own : alertKind, `${queue}: ${error instanceof Error ? error.message : String(error)}`);
        }
        throw error;
      }
    });
  }

  send<T extends AttemptJob>(queue: string, data: T, options: SendOptions = {}) {
    return this.boss.send(queue, data, options);
  }

  cancel(queue: string, id: string) {
    return this.boss.cancel(queue, id);
  }
}
