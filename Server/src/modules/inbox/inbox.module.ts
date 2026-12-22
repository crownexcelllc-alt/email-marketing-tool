import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ContactsModule } from '../contacts/contacts.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { QUEUE_WORKERS_ENABLED } from '../queue/queue.constants';
import { SenderAccountsModule } from '../sender-accounts/sender-accounts.module';
import { AiReplyService } from './ai/ai-reply.service';
import { INBOX_QUEUE_NAME } from './constants/inbox.enums';
import { InboxController } from './inbox.controller';
import { InboxProcessor } from './inbox.processor';
import { InboxService } from './inbox.service';
import { InboxMessage, InboxMessageSchema } from './schemas/inbox-message.schema';

// The repeatable IMAP sync only runs where queue workers are enabled.
const workerProviders = QUEUE_WORKERS_ENABLED ? [InboxProcessor] : [];

@Module({
  imports: [
    AuthModule,
    // SenderAccountsModule exports the SenderAccount model + SenderAccountSecretsService.
    SenderAccountsModule,
    // ContactsModule exports the Contact model (MongooseModule).
    ContactsModule,
    WorkspacesModule,
    MongooseModule.forFeature([{ name: InboxMessage.name, schema: InboxMessageSchema }]),
    BullModule.registerQueue({ name: INBOX_QUEUE_NAME }),
  ],
  controllers: [InboxController],
  providers: [InboxService, AiReplyService, ...workerProviders],
  exports: [InboxService],
})
export class InboxModule {}
