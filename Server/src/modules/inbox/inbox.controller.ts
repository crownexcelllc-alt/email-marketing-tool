import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permission } from '../../common/constants/permission.enum';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ComposeDto } from './dto/compose.dto';
import { ListThreadsDto } from './dto/list-threads.dto';
import { ReplyDto } from './dto/reply.dto';
import { SuggestReplyDto } from './dto/suggest-reply.dto';
import { InboxService } from './inbox.service';

@Controller('inbox')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.INBOX)
export class InboxController {
  constructor(private readonly inboxService: InboxService) {}

  @Get('ai-status')
  aiStatus() {
    return this.inboxService.aiStatus();
  }

  @Get('threads')
  listThreads(@CurrentUser() authUser: AuthUser, @Query() query: ListThreadsDto) {
    return this.inboxService.listThreads(authUser, query);
  }

  @Get('sent')
  listSent(@CurrentUser() authUser: AuthUser, @Query('limit') limit?: string) {
    const parsed = limit ? Number.parseInt(limit, 10) : undefined;
    return this.inboxService.listSent(authUser, Number.isFinite(parsed) ? parsed : undefined);
  }

  @Get('scheduled')
  listScheduled(@CurrentUser() authUser: AuthUser) {
    return this.inboxService.listScheduled(authUser);
  }

  @Delete('scheduled/:id')
  @RequirePermission(Permission.INBOX, 'edit')
  cancelScheduled(@CurrentUser() authUser: AuthUser, @Param('id') id: string) {
    return this.inboxService.cancelScheduled(authUser, id);
  }

  @Get('threads/:id')
  getThread(@CurrentUser() authUser: AuthUser, @Param('id') id: string) {
    return this.inboxService.getThread(authUser, id);
  }

  @Post('sync')
  @RequirePermission(Permission.INBOX, 'edit')
  sync(@CurrentUser() authUser: AuthUser) {
    return this.inboxService.syncReplies(authUser);
  }

  @Post('reply')
  @RequirePermission(Permission.INBOX, 'edit')
  reply(@CurrentUser() authUser: AuthUser, @Body() dto: ReplyDto) {
    return this.inboxService.sendReply(authUser, dto);
  }

  @Post('compose')
  @RequirePermission(Permission.INBOX, 'edit')
  compose(@CurrentUser() authUser: AuthUser, @Body() dto: ComposeDto) {
    return this.inboxService.composeMessage(authUser, dto);
  }

  @Post('suggest-reply')
  @RequirePermission(Permission.INBOX, 'edit')
  suggestReply(@CurrentUser() authUser: AuthUser, @Body() dto: SuggestReplyDto) {
    return this.inboxService.suggestReply(authUser, dto);
  }
}
