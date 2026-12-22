import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';
import { WorkspaceDataAccessDto } from '../../workspaces/dto/workspace-data-access.dto';

export class UpdateAdminUserWorkspaceRoleDto {
  @IsEnum(WorkspaceRole)
  readonly role!: WorkspaceRole;

  @IsOptional()
  @ValidateNested()
  @Type(() => WorkspaceDataAccessDto)
  readonly dataAccess?: WorkspaceDataAccessDto;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  readonly permissions?: string[];
}
