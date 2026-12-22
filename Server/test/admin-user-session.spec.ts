import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import { AppException } from '../src/common/exceptions/app.exception';
import { AuthUser } from '../src/common/types/auth-user.type';
import { AuthService } from '../src/modules/auth/auth.service';
import { UserAccountStatus } from '../src/modules/users/schemas/user.schema';
import { WorkspaceRole } from '../src/modules/workspaces/constants/workspace-role.enum';

const superAdminId = new Types.ObjectId();
const targetUserId = new Types.ObjectId();
const businessId = new Types.ObjectId();
const actingSuperAdmin: AuthUser = {
  sub: superAdminId.toString(),
  email: 'super-admin@example.com',
  isSuperAdmin: true,
  roles: [],
  permissions: ['*'],
};

function createSessionService(targetOverrides: Record<string, unknown> = {}) {
  const actor = {
    id: superAdminId.toString(),
    email: actingSuperAdmin.email,
    fullName: 'Platform Admin',
    status: UserAccountStatus.ACTIVE,
    isSuperAdmin: true,
  };
  const targetUser = {
    id: targetUserId.toString(),
    email: 'member@example.com',
    fullName: 'Business Member',
    status: UserAccountStatus.ACTIVE,
    isSuperAdmin: false,
    permissions: ['contacts', 'campaigns'],
    defaultWorkspaceId: businessId,
    workspaces: [{ workspaceId: businessId, role: WorkspaceRole.MEMBER }],
    ...targetOverrides,
  };
  const workspace = {
    id: businessId.toString(),
    members: [{ userId: targetUserId, role: WorkspaceRole.MEMBER }],
  };
  let signedPayload: Record<string, unknown> | undefined;

  const service = Object.assign(Object.create(AuthService.prototype), {
    usersService: {
      findById: async (id: string) =>
        id === superAdminId.toString() ? actor : id === targetUserId.toString() ? targetUser : null,
    },
    workspacesService: {
      findById: async (id: string) => (id === businessId.toString() ? workspace : null),
    },
    jwtService: {
      sign: (payload: Record<string, unknown>) => {
        signedPayload = payload;
        return 'scoped-user-session';
      },
    },
  }) as unknown as AuthService;

  return {
    service,
    getSignedPayload: () => signedPayload,
  };
}

test('Super Admin user session applies the selected member identity and access', async () => {
  const { service, getSignedPayload } = createSessionService();

  const session = await service.startSuperAdminUserSession(
    actingSuperAdmin,
    businessId.toString(),
    targetUserId.toString(),
  );

  assert.equal(session.accessToken, 'scoped-user-session');
  assert.equal(session.user.id, targetUserId.toString());
  assert.equal(session.user.workspaceId, businessId.toString());
  assert.deepEqual(session.user.permissions, ['contacts', 'campaigns']);
  assert.equal(session.user.isSuperAdmin, false);
  assert.deepEqual(getSignedPayload(), {
    sub: targetUserId.toString(),
    email: 'member@example.com',
    workspaceId: businessId.toString(),
    roles: [WorkspaceRole.MEMBER],
  });
});

test('Super Admin cannot open a user session in a business where that user is not a member', async () => {
  const { service } = createSessionService({ workspaces: [] });

  await assert.rejects(
    () =>
      service.startSuperAdminUserSession(
        actingSuperAdmin,
        businessId.toString(),
        targetUserId.toString(),
      ),
    (error: unknown) =>
      error instanceof AppException &&
      (error.getResponse() as { code?: string }).code === 'USER_NOT_IN_BUSINESS',
  );
});

test('disabled business users cannot be opened as an impersonated session', async () => {
  const { service } = createSessionService({ status: UserAccountStatus.DISABLED });

  await assert.rejects(
    () =>
      service.startSuperAdminUserSession(
        actingSuperAdmin,
        businessId.toString(),
        targetUserId.toString(),
      ),
    (error: unknown) =>
      error instanceof AppException &&
      (error.getResponse() as { code?: string }).code === 'ACCOUNT_DISABLED',
  );
});

test('inconsistent user and business roles do not produce a scoped session', async () => {
  const { service } = createSessionService({
    workspaces: [{ workspaceId: businessId, role: WorkspaceRole.ADMIN }],
  });

  await assert.rejects(
    () =>
      service.startSuperAdminUserSession(
        actingSuperAdmin,
        businessId.toString(),
        targetUserId.toString(),
      ),
    (error: unknown) =>
      error instanceof AppException &&
      (error.getResponse() as { code?: string }).code === 'WORKSPACE_MEMBERSHIP_INCONSISTENT',
  );
});
