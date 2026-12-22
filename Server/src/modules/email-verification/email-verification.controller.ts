import { Body, Controller, Delete, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permission } from '../../common/constants/permission.enum';
import {
  RequireAllPermissions,
  RequirePermission,
} from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { VerifyContactsDto } from './dto/verify-contacts.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { VerifyEmailsDto } from './dto/verify-emails.dto';
import {
  ContactVerificationSummary,
  EmailVerificationService,
  VerificationHistoryItem,
} from './email-verification.service';
import { EmailVerificationResult } from './types/email-verification.result';

@Controller('email-verification')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.EMAIL_VERIFIER)
export class EmailVerificationController {
  constructor(private readonly service: EmailVerificationService) {}

  /** Verify a single address and return the full breakdown. */
  @Post('verify')
  @RequirePermission(Permission.EMAIL_VERIFIER, 'edit')
  verify(
    @Body() dto: VerifyEmailDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<EmailVerificationResult> {
    return this.service.verify(authUser, dto.email);
  }

  /** Verify a list of pasted/uploaded addresses. */
  @Post('verify-batch')
  @RequirePermission(Permission.EMAIL_VERIFIER, 'edit')
  verifyBatch(
    @Body() dto: VerifyEmailsDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<EmailVerificationResult[]> {
    return this.service.verifyBatch(authUser, dto.emails);
  }

  /** Verify stored contacts and persist the resulting email status. */
  @Post('verify-contacts')
  @RequireAllPermissions(
    { permission: Permission.EMAIL_VERIFIER, action: 'edit' },
    { permission: Permission.CONTACTS, action: 'edit' },
  )
  verifyContacts(
    @Body() dto: VerifyContactsDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<ContactVerificationSummary> {
    return this.service.verifyContacts(authUser, dto);
  }

  /** Recent checked addresses for this workspace (newest first). */
  @Get('history')
  history(@CurrentUser() authUser: AuthUser): Promise<VerificationHistoryItem[]> {
    return this.service.listHistory(authUser);
  }

  /** Clears the workspace's verification history. */
  @Delete('history')
  @RequirePermission(Permission.EMAIL_VERIFIER, 'edit')
  clearHistory(@CurrentUser() authUser: AuthUser): Promise<{ cleared: number }> {
    return this.service.clearHistory(authUser);
  }
}
