import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';
import { WorkspaceDataAccessDto } from '../../workspaces/dto/workspace-data-access.dto';

export class CreateAdminUserDto {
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

  @IsOptional()
  @IsBoolean()
  readonly isSuperAdmin?: boolean;

  /**
   * Feature permission keys (see Permission enum) or the '*' wildcard for
   * unrestricted access. Validated against the real enum in the service
   * (kept as strings here so '*' is accepted alongside specific keys).
   */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  readonly permissions?: string[];

  /** Attach the new user to an existing workspace instead of creating one. */
  @IsOptional()
  @IsMongoId()
  readonly workspaceId?: string;

  @IsOptional()
  @IsEnum(WorkspaceRole)
  readonly workspaceRole?: WorkspaceRole;

  /** Per-feature visibility for an existing workspace membership. */
  @IsOptional()
  @ValidateNested()
  @Type(() => WorkspaceDataAccessDto)
  readonly dataAccess?: WorkspaceDataAccessDto;

  /** Create a new workspace for this user instead of attaching to an existing one. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  readonly workspaceName?: string;
}
