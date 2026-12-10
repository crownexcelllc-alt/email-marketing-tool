import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserAccountStatus } from '../../users/schemas/user.schema';

export class UpdateAdminUserDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  readonly fullName?: string;

  @IsOptional()
  @IsBoolean()
  readonly isSuperAdmin?: boolean;

  /** Feature permission keys or '*' for unrestricted. Validated in the service. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  readonly permissions?: string[];

  @IsOptional()
  @IsEnum(UserAccountStatus)
  readonly status?: UserAccountStatus;
}
