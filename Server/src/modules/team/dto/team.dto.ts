import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { UserAccountStatus } from '../../users/schemas/user.schema';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';
import { WorkspaceDataAccessDto } from '../../workspaces/dto/workspace-data-access.dto';

const ASSIGNABLE_ROLES = [WorkspaceRole.ADMIN, WorkspaceRole.MEMBER];

export class RenameWorkspaceDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  readonly name!: string;
}

export class AddTeamMemberDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  readonly fullName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  readonly email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(120)
  readonly password!: string;

  @IsIn(ASSIGNABLE_ROLES)
  readonly role!: WorkspaceRole;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  readonly permissions?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => WorkspaceDataAccessDto)
  readonly dataAccess?: WorkspaceDataAccessDto;
}

export class UpdateTeamMemberDto {
  @IsOptional()
  @IsIn(ASSIGNABLE_ROLES)
  readonly role?: WorkspaceRole;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  readonly permissions?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => WorkspaceDataAccessDto)
  readonly dataAccess?: WorkspaceDataAccessDto;

  @IsOptional()
  @IsEnum(UserAccountStatus)
  readonly status?: UserAccountStatus;
}
