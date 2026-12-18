import { IsEnum } from 'class-validator';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';

export class UpdateAdminUserWorkspaceRoleDto {
  @IsEnum(WorkspaceRole)
  readonly role!: WorkspaceRole;
}
