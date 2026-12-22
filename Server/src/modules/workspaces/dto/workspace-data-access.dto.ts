import { IsEnum, IsOptional } from 'class-validator';
import {
  WORKSPACE_DATA_SCOPE_VALUES,
  WorkspaceDataAccess,
  WorkspaceDataScope,
} from '../constants/workspace-data-access';

export class WorkspaceDataAccessDto implements Partial<WorkspaceDataAccess> {
  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  campaigns?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  contacts?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  senderAccounts?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  templates?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  warmup?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  inbox?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  segments?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  analytics?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  emailVerifier?: WorkspaceDataScope;

  @IsOptional()
  @IsEnum(WORKSPACE_DATA_SCOPE_VALUES)
  history?: WorkspaceDataScope;
}
