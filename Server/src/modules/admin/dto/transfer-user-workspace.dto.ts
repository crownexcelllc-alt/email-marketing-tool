import { IsBoolean, IsMongoId, IsOptional } from 'class-validator';

export class TransferUserWorkspaceDto {
  @IsMongoId()
  readonly sourceWorkspaceId!: string;

  @IsOptional()
  @IsBoolean()
  readonly includeData?: boolean;
}
