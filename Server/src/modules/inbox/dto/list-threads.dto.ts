import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { ThreadFilter } from '../constants/inbox.enums';

export class ListThreadsDto {
  @IsOptional()
  @IsEnum(ThreadFilter)
  readonly filter?: ThreadFilter;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  readonly search?: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  readonly limit?: number;
}
