import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { VerifyContactsDto } from './dto/verify-contacts.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { VerifyEmailsDto } from './dto/verify-emails.dto';
import { ContactVerificationSummary, EmailVerificationService } from './email-verification.service';
import { EmailVerificationResult } from './types/email-verification.result';

@Controller('email-verification')
@UseGuards(JwtAuthGuard)
export class EmailVerificationController {
  constructor(private readonly service: EmailVerificationService) {}

  /** Verify a single address and return the full breakdown. */
  @Post('verify')
  verify(@Body() dto: VerifyEmailDto): Promise<EmailVerificationResult> {
    return this.service.verify(dto.email);
  }

  /** Verify a list of pasted/uploaded addresses. */
  @Post('verify-batch')
  verifyBatch(@Body() dto: VerifyEmailsDto): Promise<EmailVerificationResult[]> {
    return this.service.verifyBatch(dto.emails);
  }

  /** Verify stored contacts and persist the resulting email status. */
  @Post('verify-contacts')
  verifyContacts(
    @Body() dto: VerifyContactsDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<ContactVerificationSummary> {
    return this.service.verifyContacts(authUser, dto);
  }
}
