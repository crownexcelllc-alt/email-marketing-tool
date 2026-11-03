import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  QUEUE_WORKER_SKIP_VERSION_CHECK,
  QUEUE_WORKER_SKIP_WAITING_FOR_READY,
} from '../queue/queue.constants';
import { WARMUP_JOB_NAMES, WARMUP_QUEUE_NAME } from './constants/warmup.enums';
import { WarmupService } from './warmup.service';

/**
 * Drains the warmup queue. The repeatable `cycle` job plans the day and enqueues
 * `send` / `scan` jobs, which this same worker then executes. Registered only
 * when queue workers are enabled for this process.
 */
@Injectable()
@Processor(WARMUP_QUEUE_NAME, {
  concurrency: 3,
  skipVersionCheck: QUEUE_WORKER_SKIP_VERSION_CHECK,
  skipWaitingForReady: QUEUE_WORKER_SKIP_WAITING_FOR_READY,
})
export class WarmupProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(WarmupProcessor.name);

  constructor(private readonly warmupService: WarmupService) {
    super();
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.warmupService.ensureScheduler();
    } catch (error) {
      this.logger.warn(
        `Could not ensure warmup scheduler: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case WARMUP_JOB_NAMES.CYCLE:
        await this.warmupService.runGlobalCycle();
        return;
      case WARMUP_JOB_NAMES.SEND:
        await this.warmupService.sendOneWarmup(job.data);
        return;
      case WARMUP_JOB_NAMES.SCAN:
        await this.warmupService.scanOneInbox(job.data);
        return;
      default:
        this.logger.warn(`Unknown warmup job name: ${job.name}`);
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error): void {
    this.logger.error(`Warmup job failed id=${job?.id} name=${job?.name}: ${error.message}`);
  }
}
