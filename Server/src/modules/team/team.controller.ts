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
  UseGuards,
} from '@nestjs/common';
import { Permission } from '../../common/constants/permission.enum';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AddTeamMemberDto, RenameWorkspaceDto, UpdateTeamMemberDto } from './dto/team.dto';
import { TeamMemberResponse, TeamResponse, TeamService } from './team.service';

@Controller('team')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission(Permission.TEAM)
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @Get()
  getTeam(@CurrentUser() actor: AuthUser): Promise<TeamResponse> {
    return this.teamService.getTeam(actor);
  }

  @Patch('workspace')
  @RequirePermission(Permission.TEAM, 'edit')
  renameWorkspace(
    @CurrentUser() actor: AuthUser,
    @Body() dto: RenameWorkspaceDto,
  ): Promise<{ id: string; name: string }> {
    return this.teamService.renameWorkspace(actor, dto.name);
  }

  @Post('members')
  @RequirePermission(Permission.TEAM, 'edit')
  @HttpCode(HttpStatus.CREATED)
  addMember(
    @CurrentUser() actor: AuthUser,
    @Body() dto: AddTeamMemberDto,
  ): Promise<TeamMemberResponse> {
    return this.teamService.addMember(actor, dto);
  }

  @Patch('members/:id')
  @RequirePermission(Permission.TEAM, 'edit')
  updateMember(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTeamMemberDto,
  ): Promise<TeamMemberResponse> {
    return this.teamService.updateMember(actor, id, dto);
  }

  @Delete('members/:id')
  @RequirePermission(Permission.TEAM, 'edit')
  removeMember(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<{ status: string }> {
    return this.teamService.removeMember(actor, id).then(() => ({ status: 'REMOVED' }));
  }
}
