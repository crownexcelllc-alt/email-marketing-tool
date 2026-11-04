import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class ReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  readonly threadId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(20_000)
  readonly body!: string;

  /** Marks the stored reply as AI-drafted (for reporting), optional. */
  @IsOptional()
  @IsBoolean()
  readonly aiGenerated?: boolean;
}
