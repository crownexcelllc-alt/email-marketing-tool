import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception';
import { UserAccountStatus, UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';
import { resolveWorkspaceDataAccess } from '../workspaces/constants/workspace-data-access';
import { ALL_PERMISSIONS_WILDCARD } from '../../common/constants/permission.enum';
import { WorkspaceDocument } from '../workspaces/schemas/workspace.schema';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { SettingsService } from '../settings/settings.service';
import {
  AdminBusinessDetailsResponse,
  AdminBusinessSettingsResponse,
  AdminBusinessSummaryResponse,
} from './types/admin-business.response';

@Injectable()
export class AdminBusinessesService {
  constructor(
    private readonly usersService: UsersService,
    private readonly workspacesService: WorkspacesService,
    private readonly settingsService: SettingsService,
  ) {}

  async listBusinesses(): Promise<AdminBusinessSummaryResponse[]> {
    const [workspaces, users] = await Promise.all([
      this.workspacesService.listAll(),
      this.usersService.listAll(),
    ]);
    const usersById = new Map(users.map((user) => [user.id, user]));

    return workspaces.map((workspace) => this.toSummary(workspace, usersById));
  }

  async getBusiness(businessId: string): Promise<AdminBusinessDetailsResponse> {
    const workspace = await this.workspacesService.findById(businessId);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'BUSINESS_NOT_FOUND', 'Business not found');
    }

    const [workspaceUsers, allUsers, settings] = await Promise.all([
      this.usersService.listByWorkspace(businessId),
      this.usersService.listAll(),
      this.settingsService.getSettingsForWorkspace(businessId),
    ]);
    const usersById = new Map(allUsers.map((user) => [user.id, user]));
    const summary = this.toSummary(workspace, usersById);
    const users = workspaceUsers.map((user) => {
      const membership = workspace.members.find((member) => member.userId.toString() === user.id);
      return {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: membership?.role ?? WorkspaceRole.MEMBER,
        isSuperAdmin: user.isSuperAdmin ?? false,
        permissions: user.permissions ?? [ALL_PERMISSIONS_WILDCARD],
        dataAccess: resolveWorkspaceDataAccess(
          membership?.role ?? WorkspaceRole.MEMBER,
          membership?.dataAccess,
        ),
        status: user.status ?? UserAccountStatus.ACTIVE,
        createdAt: user.createdAt,
      };
    });

    const safeSettings: AdminBusinessSettingsResponse = {
      profile: settings.profile,
      smtp: settings.smtp,
      whatsapp: {
        businessAccountId: settings.whatsapp.businessAccountId,
        phoneNumberId: settings.whatsapp.phoneNumberId,
        defaultLanguage: settings.whatsapp.defaultLanguage,
        webhookConfigured: Boolean(settings.whatsapp.webhookVerifyToken),
      },
      sendingLimits: settings.sendingLimits,
      tracking: settings.tracking,
    };

    return { ...summary, users, settings: safeSettings };
  }

  private toSummary(
    workspace: WorkspaceDocument,
    usersById: Map<string, UserDocument>,
  ): AdminBusinessSummaryResponse {
    const ownerId =
      workspace.members.find((member) => member.role === WorkspaceRole.OWNER)?.userId.toString() ??
      workspace.createdBy.toString();
    const owner = usersById.get(ownerId);

    return {
      id: workspace.id,
      name: workspace.name,
      ownerName: owner?.fullName ?? null,
      ownerEmail: owner?.email ?? null,
      memberCount: workspace.members.length,
      createdAt: workspace.createdAt,
    };
  }
}
