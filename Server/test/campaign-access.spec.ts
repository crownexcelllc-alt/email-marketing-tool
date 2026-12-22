import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpStatus } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '../src/common/types/auth-user.type';
import { AppException } from '../src/common/exceptions/app.exception';
import { resolveCampaignScope } from '../src/modules/campaigns/campaign-access';
import { WorkspaceDataScope } from '../src/modules/workspaces/constants/workspace-data-access';
import { WorkspaceRole } from '../src/modules/workspaces/constants/workspace-role.enum';
import { WorkspacesService } from '../src/modules/workspaces/workspaces.service';

function createWorkspaceService(workspace: Record<string, unknown>): WorkspacesService {
  return {
    findById: async () => workspace,
    getMemberDataAccess: async () => {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'WORKSPACE_ACCESS_DENIED',
        'You are not a member of this workspace.',
      );
    },
  } as unknown as WorkspacesService;
}

test('Super Admin acting as the selected workspace receives workspace-wide campaign scope', async () => {
  const workspaceId = new Types.ObjectId();
  const workspace = { _id: workspaceId, members: [] };
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    email: 'super-admin@example.com',
    workspaceId: workspaceId.toString(),
    actingAsWorkspaceId: workspaceId.toString(),
    isSuperAdmin: true,
  };

  const scope = await resolveCampaignScope(createWorkspaceService(workspace), user);

  assert.equal(scope.workspaceId.toString(), workspaceId.toString());
  assert.equal(scope.createdBy, undefined);
});

test('Super Admin cannot use the acting-as bypass for a different workspace', async () => {
  const workspaceId = new Types.ObjectId();
  const workspace = { _id: workspaceId, members: [] };
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    email: 'super-admin@example.com',
    workspaceId: workspaceId.toString(),
    actingAsWorkspaceId: new Types.ObjectId().toString(),
    isSuperAdmin: true,
  };

  await assert.rejects(
    () => resolveCampaignScope(createWorkspaceService(workspace), user),
    (error: unknown) =>
      error instanceof AppException &&
      (error.getResponse() as { code?: string }).code === 'WORKSPACE_ACCESS_DENIED',
  );
});

test('selected-workspace Super Admin receives full data access without membership', async () => {
  const workspaceId = new Types.ObjectId();
  const workspace = { _id: workspaceId, members: [] };
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    email: 'super-admin@example.com',
    workspaceId: workspaceId.toString(),
    actingAsWorkspaceId: workspaceId.toString(),
    isSuperAdmin: true,
  };
  const service = createWorkspaceService(workspace);

  const access = await WorkspacesService.prototype.getUserDataAccess.call(
    service,
    workspaceId.toString(),
    user,
  );

  assert.deepEqual(access.dataAccess, {
    campaigns: WorkspaceDataScope.ALL,
    contacts: WorkspaceDataScope.ALL,
    senderAccounts: WorkspaceDataScope.ALL,
    templates: WorkspaceDataScope.ALL,
  });
});

test('selected-workspace access is unavailable outside the Super Admin token workspace', async () => {
  const selectedWorkspaceId = new Types.ObjectId();
  const targetWorkspaceId = new Types.ObjectId();
  const workspace = { _id: targetWorkspaceId, members: [] };
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    email: 'super-admin@example.com',
    workspaceId: selectedWorkspaceId.toString(),
    actingAsWorkspaceId: selectedWorkspaceId.toString(),
    isSuperAdmin: true,
  };
  const service = createWorkspaceService(workspace);

  await assert.rejects(
    () =>
      WorkspacesService.prototype.getUserDataAccess.call(
        service,
        targetWorkspaceId.toString(),
        user,
      ),
    (error: unknown) =>
      error instanceof AppException &&
      (error.getResponse() as { code?: string }).code === 'WORKSPACE_ACCESS_DENIED',
  );
});

test('regular workspace members retain their configured campaign visibility', async () => {
  const workspaceId = new Types.ObjectId();
  const memberId = new Types.ObjectId();
  const workspace = {
    _id: workspaceId,
    members: [{ userId: memberId, role: WorkspaceRole.MEMBER }],
  };
  const user: AuthUser = {
    sub: memberId.toString(),
    email: 'member@example.com',
    workspaceId: workspaceId.toString(),
  };

  const scope = await resolveCampaignScope(createWorkspaceService(workspace), user);

  assert.equal(scope.workspaceId.toString(), workspaceId.toString());
  assert.equal(scope.createdBy?.toString(), memberId.toString());
});
