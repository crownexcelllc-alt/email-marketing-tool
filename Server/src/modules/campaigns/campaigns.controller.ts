import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AppException } from '../../common/exceptions/app.exception';
import { Permission } from '../../common/constants/permission.enum';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TrackingLinkService } from '../tracking/tracking-link.service';
import { EmailService } from '../email/email.service';
import { CampaignsService } from './campaigns.service';
import { SendTestEmailDto } from './dto/send-test-email.dto';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { ListCampaignAudienceDto } from './dto/list-campaign-audience.dto';
import { ListCampaignsDto } from './dto/list-campaigns.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { ListCampaignRecipientDetailsDto } from './dto/list-campaign-recipient-details.dto';
import { CampaignListResponse, CampaignResponse } from './types/campaign.response';
import { ContactListResponse } from '../contacts/types/contact.response';

@Controller('campaigns')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.CAMPAIGNS)
export class CampaignsController {
  constructor(
    private readonly campaignsService: CampaignsService,
    private readonly emailService: EmailService,
    private readonly trackingLinks: TrackingLinkService,
  ) {}

  @Post('test-email')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  @HttpCode(HttpStatus.OK)
  sendTestEmail(
    @Body() dto: SendTestEmailDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<{ status: 'SENT'; to: string; unresolvedVariables: string[] }> {
    if (!authUser.workspaceId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_REQUIRED',
        'No active workspace for this account.',
      );
    }

    return this.emailService.sendTestEmail({ ...dto, workspaceId: authUser.workspaceId });
  }

  @Post()
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  create(
    @Body() dto: CreateCampaignDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.create(dto, authUser);
  }

  @Get()
  findAll(
    @Query() query: ListCampaignsDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignListResponse> {
    return this.campaignsService.findAll(query, authUser);
  }

  @Get('email-engagement')
  emailEngagement(@CurrentUser() authUser: AuthUser) {
    return this.campaignsService.emailEngagement(authUser);
  }

  @Get(':id/contacts')
  findAudience(
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ListCampaignAudienceDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<ContactListResponse> {
    return this.campaignsService.findAudience(id, query, authUser);
  }

  @Get(':id/recipient-details')
  findRecipientDetails(
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ListCampaignRecipientDetailsDto,
    @CurrentUser() authUser: AuthUser,
  ) {
    return this.campaignsService.findRecipientDetails(id, query, authUser);
  }

  @Get(':id/export-recipients')
  async exportRecipients(
    @Param('id', ParseObjectIdPipe) id: string,
    @Query('type') type: 'sent' | 'remaining_failed',
    @CurrentUser() authUser: AuthUser,
    @Res() res: Response,
  ) {
    const csvContent = await this.campaignsService.exportRecipientsCsv(id, type, authUser);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="campaign-${id}-${type}.csv"`);
    return res.send(csvContent);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.findOne(id, authUser);
  }

  @Patch(':id')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  update(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateCampaignDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.update(id, dto, authUser);
  }

  @Post(':id/start')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  start(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
    @Req() request: Request,
  ): Promise<CampaignResponse> {
    const trackingBaseUrl = this.resolveTrackingBaseUrl(request);
    return this.campaignsService.start(id, authUser, trackingBaseUrl);
  }

  @Post(':id/pause')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  pause(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.pause(id, authUser);
  }

  @Post(':id/resume')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  resume(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
    @Req() request: Request,
  ): Promise<CampaignResponse> {
    const trackingBaseUrl = this.resolveTrackingBaseUrl(request);
    return this.campaignsService.resume(id, authUser, trackingBaseUrl);
  }

  private resolveTrackingBaseUrl(request: Request): string {
    const protocol = request.headers['x-forwarded-proto'] || request.protocol;
    const host = request.headers['x-forwarded-host'] || request.get('host');
    return this.trackingLinks.resolveBaseUrl(`${protocol}://${host}`);
  }

  @Post(':id/resend-remaining')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  resendRemaining(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.resendRemaining(id, authUser);
  }

  @Post(':id/cancel')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  cancel(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.cancel(id, authUser);
  }

  @Delete(':id')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  remove(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<{ deleted: true; id: string }> {
    return this.campaignsService.remove(id, authUser);
  }

  @Post(':id/duplicate')
  @RequirePermission(Permission.CAMPAIGNS, 'edit')
  duplicate(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<CampaignResponse> {
    return this.campaignsService.duplicate(id, authUser);
  }
}
