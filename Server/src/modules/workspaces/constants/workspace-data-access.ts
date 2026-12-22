import { WorkspaceRole } from './workspace-role.enum';
import { Types } from 'mongoose';

export enum WorkspaceDataScope {
  OWN = 'own',
  ALL = 'all',
}

export const WORKSPACE_DATA_SCOPE_VALUES = Object.values(WorkspaceDataScope);

export interface WorkspaceDataAccess {
  campaigns: WorkspaceDataScope;
  contacts: WorkspaceDataScope;
  senderAccounts: WorkspaceDataScope;
  templates: WorkspaceDataScope;
  warmup: WorkspaceDataScope;
  inbox: WorkspaceDataScope;
  segments: WorkspaceDataScope;
  analytics: WorkspaceDataScope;
  emailVerifier: WorkspaceDataScope;
  history: WorkspaceDataScope;
}

/** Keeps existing workspace behavior for memberships without explicit scopes. */
export function defaultWorkspaceDataAccess(role: WorkspaceRole): WorkspaceDataAccess {
  return {
    campaigns: role === WorkspaceRole.MEMBER ? WorkspaceDataScope.OWN : WorkspaceDataScope.ALL,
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
}

export function resolveWorkspaceDataAccess(
  role: WorkspaceRole,
  access?: Partial<WorkspaceDataAccess> | null,
): WorkspaceDataAccess {
  const defaults = defaultWorkspaceDataAccess(role);

  // Mongoose subdocuments expose saved fields through getters, not enumerable
  // own properties. Spreading one copies Mongoose internals instead of scopes.
  return {
    campaigns: access?.campaigns ?? defaults.campaigns,
    contacts: access?.contacts ?? defaults.contacts,
    senderAccounts: access?.senderAccounts ?? defaults.senderAccounts,
    templates: access?.templates ?? defaults.templates,
    warmup: access?.warmup ?? defaults.warmup,
    inbox: access?.inbox ?? defaults.inbox,
    segments: access?.segments ?? defaults.segments,
    analytics: access?.analytics ?? defaults.analytics,
    emailVerifier: access?.emailVerifier ?? defaults.emailVerifier,
    history: access?.history ?? defaults.history,
  };
}

/** Legacy records have no owner, so include them in either access mode. */
export function ownerScopeFilter(
  scope: WorkspaceDataScope,
  userId: string,
): Record<string, unknown> | null {
  if (scope === WorkspaceDataScope.ALL) return null;
  return {
    $or: [{ createdBy: new Types.ObjectId(userId) }, { createdBy: null }],
  };
}

export function appendOwnerScope(
  filter: Record<string, unknown>,
  scope: WorkspaceDataScope,
  userId: string,
): void {
  const ownerFilter = ownerScopeFilter(scope, userId);
  if (!ownerFilter) return;

  const existing = Array.isArray(filter.$and) ? filter.$and : [];
  filter.$and = [...existing, ownerFilter];
}
