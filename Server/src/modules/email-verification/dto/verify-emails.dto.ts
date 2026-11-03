import { ArrayMaxSize, ArrayMinSize, IsArray, IsString } from 'class-validator';
import { EMAIL_VERIFY_CONFIG } from '../constants/email-verification.enums';

export class VerifyEmailsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Provide at least one email address.' })
  @ArrayMaxSize(EMAIL_VERIFY_CONFIG.maxBulk, {
    message: `You can verify up to ${EMAIL_VERIFY_CONFIG.maxBulk} addresses at a time.`,
  })
  @IsString({ each: true })
  emails!: string[];
}
