import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * Enable / disable warmup for a sender and tune its ramp, plus (optionally)
 * attach IMAP credentials so the engine can rescue warmup mail from spam and
 * send replies. IMAP is optional — without it warmup still sends, it just can't
 * confirm inbox placement or reply.
 */
export class UpdateWarmupDto {
  @IsOptional()
  @IsBoolean()
  readonly enabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  readonly rampStartVolume?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  readonly rampIncrementPerDay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5000)
  readonly maxDailyVolume?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  readonly replyRatePercent?: number;

  // ---- IMAP configuration (optional) ----

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  readonly imapHost?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  readonly imapPort?: number;

  @IsOptional()
  @IsBoolean()
  readonly imapSecure?: boolean;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  readonly imapUser?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  readonly imapPass?: string;
}
