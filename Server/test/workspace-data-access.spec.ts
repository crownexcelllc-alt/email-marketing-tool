import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValidationPipe } from '@nestjs/common';
import { Connection, Model, model, Types } from 'mongoose';
import { AdminUsersController } from '../src/modules/admin/admin-users.controller';
import { AdminUsersService } from '../src/modules/admin/admin-users.service';
import { UpdateAdminUserWorkspaceRoleDto } from '../src/modules/admin/dto/update-admin-user-workspace-role.dto';
import { User, UserSchema } from '../src/modules/users/schemas/user.schema';
import { UsersService } from '../src/modules/users/users.service';
import {
  resolveWorkspaceDataAccess,
  WorkspaceDataAccess,
  WorkspaceDataScope,
} from '../src/modules/workspaces/constants/workspace-data-access';
import { WorkspaceRole } from '../src/modules/workspaces/constants/workspace-role.enum';
import { Workspace, WorkspaceSchema } from '../src/modules/workspaces/schemas/workspace.schema';
import { WorkspacesService } from '../src/modules/workspaces/workspaces.service';

// Hydrate the actual database schema without connecting to an application database.
const WorkspaceModel = model<Workspace>('WorkspaceDataAccessTest', WorkspaceSchema);
const all: WorkspaceDataAccess = {
  campaigns: WorkspaceDataScope.ALL,
  contacts: WorkspaceDataScope.ALL,
  senderAccounts: WorkspaceDataScope.ALL,
  templates: WorkspaceDataScope.ALL,
  warmup: WorkspaceDataScope.ALL,
  inbox: WorkspaceDataScope.ALL,
  segments: WorkspaceDataScope.ALL,
  analytics: WorkspaceDataScope.ALL,
  emailVerifier: WorkspaceDataScope.ALL,
  history: WorkspaceDataScope.ALL,
};
const own: WorkspaceDataAccess = {
  campaigns: WorkspaceDataScope.OWN,
  contacts: WorkspaceDataScope.OWN,
  senderAccounts: WorkspaceDataScope.OWN,
  templates: WorkspaceDataScope.OWN,
  warmup: WorkspaceDataScope.OWN,
  inbox: WorkspaceDataScope.OWN,
  segments: WorkspaceDataScope.OWN,
  analytics: WorkspaceDataScope.OWN,
  emailVerifier: WorkspaceDataScope.OWN,
  history: WorkspaceDataScope.OWN,
};

function hydrateMember(role: WorkspaceRole, dataAccess?: Partial<WorkspaceDataAccess>) {
  return WorkspaceModel.hydrate({
    _id: new Types.ObjectId(),
    name: 'Access regression workspace',
    createdBy: new Types.ObjectId(),
    members: [{ userId: new Types.ObjectId(), role, dataAccess }],
  }).members[0];
}

test('saved all-workspace visibility survives reading a hydrated member', () => {
  const member = hydrateMember(WorkspaceRole.MEMBER, all);
  assert.equal(member.dataAccess?.campaigns, WorkspaceDataScope.ALL);

  const resolved = resolveWorkspaceDataAccess(member.role, member.dataAccess);
  assert.deepEqual(resolved, all);
  assert.deepEqual(JSON.parse(JSON.stringify(resolved)), all);
});

test('saved own-only visibility is respected for every role and data category', () => {
  for (const role of Object.values(WorkspaceRole)) {
    const member = hydrateMember(role, own);
    assert.deepEqual(resolveWorkspaceDataAccess(role, member.dataAccess), own);
  }
});

test('mixed scopes resolve identically for hydrated and plain membership settings', () => {
  const access = { ...own, campaigns: WorkspaceDataScope.ALL, templates: WorkspaceDataScope.ALL };
  const member = hydrateMember(WorkspaceRole.MEMBER, access);
  assert.deepEqual(resolveWorkspaceDataAccess(member.role, member.dataAccess), access);
  assert.deepEqual(resolveWorkspaceDataAccess(member.role, access), access);
});

test('legacy memberships without settings retain their existing role defaults', () => {
  for (const role of Object.values(WorkspaceRole)) {
    const member = hydrateMember(role);
    const expected =
      role === WorkspaceRole.MEMBER ? { ...all, campaigns: WorkspaceDataScope.OWN } : all;
    assert.deepEqual(resolveWorkspaceDataAccess(role, member.dataAccess), expected);
    assert.deepEqual(resolveWorkspaceDataAccess(role, null), expected);
  }
});

test('partial hydrated settings only override the supplied scopes', () => {
  const member = hydrateMember(WorkspaceRole.MEMBER, { campaigns: WorkspaceDataScope.ALL });
  assert.deepEqual(resolveWorkspaceDataAccess(member.role, member.dataAccess), all);
  assert.deepEqual(
    resolveWorkspaceDataAccess(WorkspaceRole.ADMIN, { contacts: WorkspaceDataScope.OWN }),
    { ...all, contacts: WorkspaceDataScope.OWN },
  );
});

test('admin save verification and reopening edit both preserve the selected scopes', async (t) => {
  const userId = new Types.ObjectId();
  const workspaceId = new Types.ObjectId();
  const UserModel = model<User>('WorkspaceDataAccessUserTest', UserSchema);
  const userRecord = {
    _id: userId,
    fullName: 'Access test member',
    email: 'access-test@example.com',
    workspaces: [{ workspaceId, role: WorkspaceRole.MEMBER }],
  };
  const workspaceRecord = {
    _id: workspaceId,
    name: 'Access regression workspace',
    createdBy: userId,
    members: [{ userId, role: WorkspaceRole.MEMBER, dataAccess: own }],
  };
  const users = new UsersService({} as Model<User>);
  const workspaces = new WorkspacesService({} as Model<Workspace>);
  // Return fresh hydrated documents on every read, just like the real services.
  t.mock.method(users, 'findById', async () => UserModel.hydrate(userRecord));
  t.mock.method(users, 'listAll', async () => [UserModel.hydrate(userRecord)]);
  t.mock.method(workspaces, 'findById', async () => WorkspaceModel.hydrate(workspaceRecord));
  t.mock.method(workspaces, 'listAll', async () => [WorkspaceModel.hydrate(workspaceRecord)]);
  const endSession = t.mock.fn(async () => undefined);
  // Only Mongo I/O is faked; DTO validation, controller, save verification,
  // schema hydration, and the response used to reopen Edit are real.
  const connection = {
    startSession: async () => ({
      withTransaction: async (callback: () => Promise<void>) => callback(),
      endSession,
    }),
    collection: (name: string) => ({
      updateOne: async (_filter: unknown, update: { $set: Record<string, unknown> }) => {
        if (name === 'users') {
          userRecord.workspaces[0].role = update.$set['workspaces.$.role'] as WorkspaceRole;
        } else {
          assert.equal(name, 'workspaces');
          workspaceRecord.members[0].role = update.$set['members.$.role'] as WorkspaceRole;
          // BSON persistence must not receive circular Mongoose internals.
          workspaceRecord.members[0].dataAccess = JSON.parse(
            JSON.stringify(update.$set['members.$.dataAccess']),
          );
        }
        return { matchedCount: 1, modifiedCount: 1 };
      },
    }),
  } as unknown as Connection;
  const controller = new AdminUsersController(new AdminUsersService(users, workspaces, connection));
  const validation = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  });

  for (const dataAccess of [all, own, { ...own, campaigns: WorkspaceDataScope.ALL }, all]) {
    const dto = await validation.transform(
      { role: WorkspaceRole.MEMBER, dataAccess },
      { type: 'body', metatype: UpdateAdminUserWorkspaceRoleDto },
    );
    assert.deepEqual(
      await controller.updateWorkspaceRole(userId.toString(), workspaceId.toString(), dto),
      {
        status: 'ROLE_UPDATED',
      },
    );
    const [reopenedUser] = await controller.listUsers();
    assert.deepEqual(reopenedUser.workspaces[0].dataAccess, dataAccess);
    assert.deepEqual(
      (await workspaces.getMemberDataAccess(workspaceId.toString(), userId.toString())).dataAccess,
      dataAccess,
    );
  }
  assert.equal(endSession.mock.callCount(), 4);
});
