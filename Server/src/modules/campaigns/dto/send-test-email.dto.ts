import { Transform } from 'class-transformer';
import { IsEmail, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

export class SendTestEmailDto {
  @IsMongoId()
  readonly senderAccountId!: string;

  /** Required unless customHtml is provided (custom-message mode). */
  @IsOptional()
  @IsMongoId()
  readonly templateId?: string;

  /** Written custom message; rendered directly instead of any saved template. */
  @IsOptional()
  @IsString()
  readonly customHtml?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  readonly customSubject?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  readonly to!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  readonly campaignName?: string;

  /** A real audience contact whose fields fill the {{merge tags}} in the test. */
  @IsOptional()
  @IsMongoId()
  readonly sampleContactId?: string;
}
