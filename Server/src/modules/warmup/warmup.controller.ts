import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permission } from '../../common/constants/permission.enum';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { UpdateWarmupDto } from './dto/update-warmup.dto';
import { WarmupService } from './warmup.service';

@Controller('warmup')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.WARMUP)
export class WarmupController {
  constructor(private readonly warmupService: WarmupService) {}

  /** Pool summary + every email sender with its warmup config and stats. */
  @Get('overview')
  overview(@CurrentUser() authUser: AuthUser) {
    return this.warmupService.getOverview(authUser);
  }

  /** Live activity feed (sends, receipts, spam rescues, replies, failures). */
  @Get('events')
  events(@CurrentUser() authUser: AuthUser, @Query('limit') limit?: string) {
    return this.warmupService.listEvents(authUser, limit ? Number(limit) : 50);
  }

  /** One mailbox's warm-up mail, split into Outgoing and Incoming. */
  @Get('senders/:id/mail')
  mailbox(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
    @Query('limit') limit?: string,
  ) {
    return this.warmupService.listMailbox(id, authUser, limit ? Number(limit) : 50);
  }

  /** Enable/disable warmup, tune the ramp, or attach IMAP credentials. */
  @Patch('senders/:id')
  @RequirePermission(Permission.WARMUP, 'edit')
  update(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateWarmupDto,
    @CurrentUser() authUser: AuthUser,
  ) {
    return this.warmupService.updateConfig(id, dto, authUser);
  }

  /** Verify the saved IMAP credentials and locate the spam folder. */
  @Post('senders/:id/test-imap')
  @RequirePermission(Permission.WARMUP, 'edit')
  testImap(@Param('id', ParseObjectIdPipe) id: string, @CurrentUser() authUser: AuthUser) {
    return this.warmupService.testImap(id, authUser);
  }

  /** Kick off one warmup cycle immediately for the current workspace. */
  @Post('run-now')
  @RequirePermission(Permission.WARMUP, 'edit')
  runNow(@CurrentUser() authUser: AuthUser) {
    return this.warmupService.runNow(authUser);
  }
}
