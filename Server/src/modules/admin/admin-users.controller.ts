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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AuthUser } from '../../common/types/auth-user.type';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminUsersService } from './admin-users.service';
import { CreateAdminUserDto } from './dto/create-admin-user.dto';
import { ResetAdminUserPasswordDto } from './dto/reset-admin-user-password.dto';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import { TransferUserWorkspaceDto } from './dto/transfer-user-workspace.dto';
import { UpdateAdminUserWorkspaceRoleDto } from './dto/update-admin-user-workspace-role.dto';
import { SuperAdminGuard } from './guards/super-admin.guard';
import { AdminUserResponse, AdminWorkspaceOption } from './types/admin-user.response';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';

/**
 * Platform-level Super Admin panel: create/manage every user account and
 * what they can access. Gated by SuperAdminGuard — no partial access.
 */
@Controller('admin/users')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Get()
  listUsers(): Promise<AdminUserResponse[]> {
    return this.adminUsersService.listUsers();
  }

  @Get('workspaces')
  listWorkspaceOptions(): Promise<AdminWorkspaceOption[]> {
    return this.adminUsersService.listWorkspaceOptions();
  }

  @Delete('workspaces/:id')
  async deleteWorkspace(
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<{ status: string; storageCleanupFailed: boolean }> {
    const result = await this.adminUsersService.deleteWorkspace(id);
    return { status: 'DELETED', ...result };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createUser(
    @Body() dto: CreateAdminUserDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<AdminUserResponse> {
    return this.adminUsersService.createUser(dto, authUser.sub);
  }

  @Patch(':id')
  updateUser(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateAdminUserDto,
    @CurrentUser() authUser: AuthUser,
  ): Promise<AdminUserResponse> {
    return this.adminUsersService.updateUser(id, dto, authUser.sub);
  }

  @Post(':id/transfer-workspace')
  @HttpCode(HttpStatus.OK)
  transferWorkspace(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: TransferUserWorkspaceDto,
  ): Promise<{ status: string }> {
    return this.adminUsersService
      .transferUserWorkspace(
        id,
        dto.sourceWorkspaceId,
        dto.targetWorkspaceId,
        dto.targetRole ?? WorkspaceRole.MEMBER,
        dto.includeData ?? false,
      )
      .then(() => ({ status: 'TRANSFERRED' }));
  }

  @Patch(':id/workspaces/:workspaceId/role')
  updateWorkspaceRole(
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('workspaceId', ParseObjectIdPipe) workspaceId: string,
    @Body() dto: UpdateAdminUserWorkspaceRoleDto,
  ): Promise<{ status: string }> {
    return this.adminUsersService
      .updateUserWorkspaceRole(id, workspaceId, dto.role, dto.dataAccess, dto.permissions)
      .then(() => ({ status: 'ROLE_UPDATED' }));
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ResetAdminUserPasswordDto,
  ): Promise<{ status: string }> {
    return this.adminUsersService
      .resetPassword(id, dto.newPassword)
      .then(() => ({ status: 'PASSWORD_RESET' }));
  }

  @Delete(':id')
  deleteUser(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() authUser: AuthUser,
  ): Promise<{ status: string }> {
    return this.adminUsersService.deleteUser(id, authUser.sub).then(() => ({ status: 'DELETED' }));
  }
}
