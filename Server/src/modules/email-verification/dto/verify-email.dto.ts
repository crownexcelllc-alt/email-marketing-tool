import { IsEmail } from 'class-validator';

export class VerifyEmailDto {
  @IsEmail({}, { message: 'A valid email address is required.' })
  email!: string;
}
