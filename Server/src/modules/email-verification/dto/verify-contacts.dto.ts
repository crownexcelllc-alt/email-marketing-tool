import { IsArray, IsBoolean, IsMongoId, IsOptional } from 'class-validator';

export class VerifyContactsDto {
  /**
   * Specific contacts to verify. Omit to verify the whole workspace (bounded by
   * `onlyUnverified`).
   */
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  contactIds?: string[];

  /**
   * When true (the default), contacts already marked valid/invalid are skipped
   * so a re-run only fills in the unknowns.
   */
  @IsOptional()
  @IsBoolean()
  onlyUnverified?: boolean;
}
