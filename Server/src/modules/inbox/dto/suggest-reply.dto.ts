import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class SuggestReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  readonly threadId!: string;

  /** Optional steer, e.g. "politely decline" or "offer a Tuesday call". */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  readonly instruction?: string;
}
