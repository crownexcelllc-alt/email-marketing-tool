import { HttpStatus } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/types/auth-user.type';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { Campaign } from './schemas/campaign.schema';

export interface CampaignScope {
  workspaceId: Types.ObjectId;
  createdBy?: Types.ObjectId;
}

export async function resolveCampaignScope(
  workspaces: WorkspacesService,
  user: AuthUser,
): Promise<CampaignScope> {
  if (!user.workspaceId) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'WORKSPACE_CONTEXT_REQUIRED',
      'workspaceId is required in the authenticated context',
    );
  }
  if (!Types.ObjectId.isValid(user.workspaceId)) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_WORKSPACE_ID', 'Invalid workspaceId');
  }
  const workspace = await workspaces.findById(user.workspaceId);
  if (!workspace) {
    throw new AppException(HttpStatus.NOT_FOUND, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
  }

  // Use current membership so removal or demotion takes effect on the next request.
  const member = workspace.members.find((entry) => entry.userId.equals(user.sub));
  if (!member) {
    throw new AppException(HttpStatus.FORBIDDEN, 'WORKSPACE_ACCESS_DENIED', 'Access denied');
  }
  if (member.role === WorkspaceRole.ADMIN || member.role === WorkspaceRole.OWNER) {
    return { workspaceId: workspace._id };
  }
  return { workspaceId: workspace._id, createdBy: member.userId };
}

// Restrict event queries before counts, pagination and aggregation.
export async function campaignEventFilter(
  campaigns: Model<Campaign>,
  scope: CampaignScope,
  requestedId?: Types.ObjectId,
) {
  if (!scope.createdBy) return requestedId;
  const query = requestedId ? { ...scope, _id: requestedId } : { ...scope };
  return { $in: await campaigns.distinct('_id', query).exec() };
}
