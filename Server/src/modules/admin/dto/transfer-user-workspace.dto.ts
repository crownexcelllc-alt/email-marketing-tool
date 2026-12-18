import { IsBoolean, IsEnum, IsMongoId, IsOptional } from 'class-validator';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';

export class TransferUserWorkspaceDto {
  @IsMongoId()
  readonly sourceWorkspaceId!: string;

  @IsMongoId()
  readonly targetWorkspaceId!: string;

  @IsOptional()
  @IsEnum(WorkspaceRole)
  readonly targetRole?: WorkspaceRole;

  @IsOptional()
  @IsBoolean()
  readonly includeData?: boolean;
}
