import { IsEmail, IsISO8601, IsMongoId, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

/** Start a brand-new conversation: send an email from a connected mailbox. */
export class ComposeDto {
  @IsMongoId()
  readonly senderAccountId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  readonly to!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(255)
  readonly subject!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(20_000)
  readonly body!: string;

  /** ISO timestamp to send later. Omit to send immediately. */
  @IsOptional()
  @IsISO8601()
  readonly scheduledFor?: string;
}
