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
}
