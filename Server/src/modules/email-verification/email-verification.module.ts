import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ContactsModule } from '../contacts/contacts.module';
import { EmailVerificationController } from './email-verification.controller';
import { EmailVerificationService } from './email-verification.service';
import { EmailVerifierService } from './email-verifier.service';
import {
  EmailVerificationLog,
  EmailVerificationLogSchema,
} from './schemas/email-verification-log.schema';

@Module({
  // ContactsModule re-exports its Mongoose models, so the Contact model is
  // available here without re-registering the schema (keeps one source of truth).
  imports: [
    AuthModule,
    WorkspacesModule,
    ContactsModule,
    MongooseModule.forFeature([
      { name: EmailVerificationLog.name, schema: EmailVerificationLogSchema },
    ]),
  ],
  controllers: [EmailVerificationController],
  providers: [EmailVerifierService, EmailVerificationService],
  exports: [EmailVerifierService, EmailVerificationService],
})
export class EmailVerificationModule {}
