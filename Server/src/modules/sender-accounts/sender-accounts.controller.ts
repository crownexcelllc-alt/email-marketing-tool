import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permission } from '../../common/constants/permission.enum';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateSenderAccountDto } from './dto/create-sender-account.dto';
import { ListSenderAccountsDto } from './dto/list-sender-accounts.dto';
import { UpdateSenderAccountDto } from './dto/update-sender-account.dto';
import { SenderAccountsService } from './sender-accounts.service';
import {
  SenderAccountResponse,
  SenderAccountSmtpPasswordResponse,
  SenderAccountTestResponse,
} from './types/sender-account.response';

@Controller('sender-accounts')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.SENDER_ACCOUNTS)
export class SenderAccountsController {
  constructor(private readonly senderAccountsService: SenderAccountsService) {}

  @Post()
  @RequirePermission(Permission.SENDER_ACCOUNTS, 'edit')
  create(
    @Body() dto: CreateSenderAccountDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<SenderAccountResponse> {
    return this.senderAccountsService.create(dto, authUser);
  }

  @Get()
  findAll(
    @Query() query: ListSenderAccountsDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<SenderAccountResponse[]> {
    return this.senderAccountsService.findAll(query, authUser);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<SenderAccountResponse> {
    return this.senderAccountsService.findOne(id, authUser);
  }

  @Get(':id/reveal-smtp-password')
  revealSmtpPassword(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<SenderAccountSmtpPasswordResponse> {
    return this.senderAccountsService.revealSmtpPassword(id, authUser);
  }

  @Patch(':id')
  @RequirePermission(Permission.SENDER_ACCOUNTS, 'edit')
  update(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateSenderAccountDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<SenderAccountResponse> {
    return this.senderAccountsService.update(id, dto, authUser);
  }

  @Delete(':id')
  @RequirePermission(Permission.SENDER_ACCOUNTS, 'edit')
  remove(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<{ deleted: true; id: string }> {
    return this.senderAccountsService.remove(id, authUser);
  }

  @Post(':id/test')
  @RequirePermission(Permission.SENDER_ACCOUNTS, 'edit')
  test(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<SenderAccountTestResponse> {
    return this.senderAccountsService.test(id, authUser);
  }
}
