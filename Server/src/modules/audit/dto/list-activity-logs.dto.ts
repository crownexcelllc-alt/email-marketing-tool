import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ActivityLogSource } from '../schemas/activity-log.schema';

export class ListActivityLogsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  readonly page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  readonly limit?: number;

  /** Matches user email, action, path or error message. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  readonly search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  readonly category?: string;

  @IsOptional()
  @IsIn(['success', 'failure'])
  readonly outcome?: 'success' | 'failure';

  @IsOptional()
  @IsEnum(ActivityLogSource)
  readonly source?: ActivityLogSource;

  @IsOptional()
  @IsMongoId()
  readonly userId?: string;

  @IsOptional()
  @IsMongoId()
  readonly workspaceId?: string;

  @IsOptional()
  @IsDateString()
  readonly from?: string;

  @IsOptional()
  @IsDateString()
  readonly to?: string;
}
