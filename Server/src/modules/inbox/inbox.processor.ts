import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  QUEUE_WORKER_SKIP_VERSION_CHECK,
  QUEUE_WORKER_SKIP_WAITING_FOR_READY,
} from '../queue/queue.constants';
import { INBOX_JOB_NAMES, INBOX_QUEUE_NAME } from './constants/inbox.enums';
import { InboxService } from './inbox.service';

/**
 * Drains the inbox queue. On boot it registers the repeatable sync job; each run
 * pulls new prospect replies from every connected mailbox so they are captured
 * automatically. Registered only when queue workers are enabled for this process.
 */
@Injectable()
@Processor(INBOX_QUEUE_NAME, {
  concurrency: 1,
  skipVersionCheck: QUEUE_WORKER_SKIP_VERSION_CHECK,
  skipWaitingForReady: QUEUE_WORKER_SKIP_WAITING_FOR_READY,
})
export class InboxProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(InboxProcessor.name);

  constructor(private readonly inboxService: InboxService) {
    super();
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.inboxService.ensureScheduler();
    } catch (error) {
      this.logger.warn(
        `Could not ensure inbox scheduler: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case INBOX_JOB_NAMES.SYNC: {
        const result = await this.inboxService.syncAllMailboxes();
        if (result.newMessages > 0) {
          this.logger.log(
            `Inbox auto-sync: ${result.newMessages} new repl${
              result.newMessages === 1 ? 'y' : 'ies'
            } across ${result.mailboxesChecked} mailbox(es).`,
          );
        }
        return;
      }
      case INBOX_JOB_NAMES.SEND_SCHEDULED: {
        await this.inboxService.sendScheduledMessage(String(job.data?.messageId ?? ''));
        return;
      }
      default:
        this.logger.warn(`Unknown inbox job name: ${job.name}`);
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error): void {
    this.logger.error(`Inbox job failed id=${job?.id} name=${job?.name}: ${error.message}`);
  }
}
