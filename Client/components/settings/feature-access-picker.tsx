'use client';

import {
  BarChart3,
  Check,
  ContactRound,
  FileClock,
  FileText,
  Inbox,
  KeyRound,
  LayoutTemplate,
  MailCheck,
  Megaphone,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import {
  ALL_PERMISSIONS_WILDCARD,
  getFeatureAccessLevel,
  PERMISSION_OPTIONS,
  setFeatureAccessLevel,
  type FeatureAccessLevel,
  type Permission,
} from '@/lib/constants/permissions';
import type { WorkspaceDataAccess, WorkspaceDataScope } from '@/lib/types/team';

export type FeatureDataAccessOption = {
  key: keyof WorkspaceDataAccess;
  label: string;
};

export interface FeatureAccessPickerProps {
  permissions: string[];
  onPermissionsChange: (permissions: string[]) => void;
  fullAccess: boolean;
  onFullAccessChange: (fullAccess: boolean) => void;
  dataAccess?: WorkspaceDataAccess;
  onDataAccessChange?: (dataAccess: WorkspaceDataAccess) => void;
  dataAccessOptions?: readonly FeatureDataAccessOption[];
  dataVisibilityDisabled?: boolean;
  dataVisibilityEmptyText?: string;
  disabled?: boolean;
  embedded?: boolean;
  showFeatureAccess?: boolean;
  showDataVisibility?: boolean;
}

type PermissionPresentation = {
  icon: LucideIcon;
  description: string;
};

const DEFAULT_DATA_ACCESS_OPTIONS: readonly FeatureDataAccessOption[] = [
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'senderAccounts', label: 'Sender accounts' },
  { key: 'templates', label: 'Templates' },
  { key: 'warmup', label: 'Warm-up' },
  { key: 'inbox', label: 'Inbox' },
  { key: 'segments', label: 'Segments' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'emailVerifier', label: 'Email verifier' },
  { key: 'history', label: 'History' },
];

const PERMISSION_PRESENTATION: Record<Permission, PermissionPresentation> = {
  contacts: { icon: ContactRound, description: 'Manage people and contact lists' },
  campaigns: { icon: Megaphone, description: 'Create and send email campaigns' },
  templates: { icon: LayoutTemplate, description: 'Build reusable email templates' },
  sender_accounts: { icon: KeyRound, description: 'Connect and manage sender accounts' },
  warmup: { icon: MailCheck, description: 'Monitor sender warm-up activity' },
  inbox: { icon: Inbox, description: 'Read and handle replies' },
  segments: { icon: SlidersHorizontal, description: 'Create and manage audience segments' },
  analytics: { icon: BarChart3, description: 'Review delivery and campaign analytics' },
  email_verifier: { icon: ShieldCheck, description: 'Verify and clean email addresses' },
  history: { icon: FileClock, description: 'Review account activity history' },
  team: { icon: UsersRound, description: 'Manage team members and access' },
  settings: { icon: Settings2, description: 'Configure business settings' },
};

function checkboxClassName(disabled: boolean): string {
  return [
    'h-4 w-4 rounded border-zinc-500 bg-transparent accent-emerald-500',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
  ].join(' ');
}

export function FeatureAccessPicker({
  permissions,
  onPermissionsChange,
  fullAccess,
  onFullAccessChange,
  dataAccess,
  onDataAccessChange,
  dataAccessOptions = DEFAULT_DATA_ACCESS_OPTIONS,
  dataVisibilityDisabled = false,
  dataVisibilityEmptyText = 'Select a business to configure record visibility.',
  disabled = false,
  embedded = false,
  showFeatureAccess = true,
  showDataVisibility = Boolean(dataAccess && onDataAccessChange),
}: FeatureAccessPickerProps) {
  const hasDataAccess = Boolean(dataAccess && onDataAccessChange);
  const showRecordsColumn = showDataVisibility;
  const dataControlsDisabled = disabled || dataVisibilityDisabled || !hasDataAccess;
  const enabledFeatureCount = fullAccess
    ? PERMISSION_OPTIONS.length
    : PERMISSION_OPTIONS.filter(
        (option) => getFeatureAccessLevel(permissions, option.value) !== 'none',
      ).length;

  const updateFeature = (permission: Permission, level: FeatureAccessLevel) => {
    onPermissionsChange(setFeatureAccessLevel(permissions, permission, level));
  };

  const handleViewChange = (permission: Permission, checked: boolean) => {
    if (checked) {
      const currentLevel = getFeatureAccessLevel(permissions, permission);
      updateFeature(permission, currentLevel === 'edit' ? 'edit' : 'view');
      return;
    }

    updateFeature(permission, 'none');
  };

  const handleEditChange = (permission: Permission, checked: boolean) => {
    const currentLevel = getFeatureAccessLevel(permissions, permission);
    updateFeature(permission, checked ? 'edit' : currentLevel === 'edit' ? 'view' : currentLevel);
  };

  const handleFullAccessChange = (nextFullAccess: boolean) => {
    if (!nextFullAccess) {
      const hasNoExplicitPermissions = permissions.length === 0;
      if (permissions.includes(ALL_PERMISSIONS_WILDCARD) || hasNoExplicitPermissions) {
        onPermissionsChange(PERMISSION_OPTIONS.map((option) => `${option.value}:edit`));
      }
    }
    onFullAccessChange(nextFullAccess);
  };

  const handleDataAccessChange = (
    key: keyof WorkspaceDataAccess,
    scope: WorkspaceDataScope,
  ) => {
    if (!dataAccess || !onDataAccessChange) return;
    onDataAccessChange({ ...dataAccess, [key]: scope });
  };

  const gridColumns = showFeatureAccess
    ? showRecordsColumn
      ? 'grid-cols-[minmax(12rem,1fr)_4rem_4rem_5.5rem]'
      : 'grid-cols-[minmax(12rem,1fr)_4rem_4rem]'
    : 'grid-cols-[minmax(12rem,1fr)_5.5rem]';

  const content = (
    <div className="space-y-4">
      {!embedded ? (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">Page access</h3>
          <p className="text-xs leading-5 text-muted-foreground">
            Choose which pages this person can open, what they can change, and which records they can see.
          </p>
        </div>
      ) : null}

      {showFeatureAccess ? (
        <label
          className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors ${
            fullAccess
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-border bg-background hover:border-emerald-500/40'
          } ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
        >
          <input
            type="checkbox"
            className={`${checkboxClassName(disabled)} mt-0.5`}
            checked={fullAccess}
            disabled={disabled}
            onChange={(event) => handleFullAccessChange(event.target.checked)}
          />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
              Full access to every page
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                {fullAccess ? 'Enabled' : 'Preset'}
              </span>
            </span>
            <span className="mt-1 block text-xs leading-5 text-muted-foreground">
              {fullAccess
                ? 'All page actions are enabled. Record visibility can still be limited below.'
                : 'Grant view and edit access across every page in one click.'}
            </span>
          </span>
        </label>
      ) : null}

      {showRecordsColumn && (dataVisibilityDisabled || !hasDataAccess) ? (
        <p className="rounded-lg border border-dashed border-border bg-background px-3 py-2.5 text-xs leading-5 text-muted-foreground">
          {dataVisibilityEmptyText}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-background shadow-sm">
        <div className={`grid min-w-[29rem] ${gridColumns}`}>
          <div className="contents text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <div className="border-b border-border bg-muted/40 px-4 py-3">Page</div>
            {showFeatureAccess ? (
              <>
                <div className="border-b border-border bg-muted/40 px-2 py-3 text-center">View</div>
                <div className="border-b border-border bg-muted/40 px-2 py-3 text-center">Edit</div>
              </>
            ) : null}
            {showRecordsColumn ? (
              <div className="border-b border-border bg-muted/40 px-2 py-3 text-center">All records</div>
            ) : null}
          </div>

          {PERMISSION_OPTIONS.map((option) => {
            const presentation = PERMISSION_PRESENTATION[option.value];
            const Icon = presentation.icon;
            const accessLevel = getFeatureAccessLevel(permissions, option.value);
            const viewChecked = fullAccess || accessLevel !== 'none';
            const editChecked = fullAccess || accessLevel === 'edit';
            const recordOption = dataAccessOptions.find(({ key }) => {
              const permissionKey =
                key === 'senderAccounts'
                  ? 'sender_accounts'
                  : key === 'emailVerifier'
                    ? 'email_verifier'
                    : key;
              return permissionKey === option.value;
            });
            const recordScope = recordOption ? dataAccess?.[recordOption.key] ?? 'all' : undefined;
            const recordDisabled = dataControlsDisabled || !recordOption;

            return (
              <div
                key={option.value}
                className={`contents ${disabled ? 'opacity-70' : ''}`}
              >
                <div className="border-b border-border px-4 py-3.5 last:border-b-0">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{option.label}</span>
                      <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
                        {presentation.description}
                      </span>
                    </span>
                  </div>
                </div>

                {showFeatureAccess ? (
                  <>
                    <div className="flex items-center justify-center border-b border-border px-2 py-3.5">
                      <input
                        type="checkbox"
                        aria-label={`View ${option.label}`}
                        className={checkboxClassName(disabled || fullAccess)}
                        checked={viewChecked}
                        disabled={disabled || fullAccess}
                        onChange={(event) => handleViewChange(option.value, event.target.checked)}
                      />
                    </div>
                    <div className="flex items-center justify-center border-b border-border px-2 py-3.5">
                      <input
                        type="checkbox"
                        aria-label={`Edit ${option.label}`}
                        className={checkboxClassName(disabled || fullAccess)}
                        checked={editChecked}
                        disabled={disabled || fullAccess}
                        onChange={(event) => handleEditChange(option.value, event.target.checked)}
                      />
                    </div>
                  </>
                ) : null}

                {showRecordsColumn ? (
                  <div className="flex items-center justify-center border-b border-border px-2 py-3.5">
                    {recordOption ? (
                      <input
                        type="checkbox"
                        aria-label={`All ${recordOption.label}`}
                        className={checkboxClassName(recordDisabled)}
                        checked={recordScope === 'all'}
                        disabled={recordDisabled}
                        onChange={(event) =>
                          handleDataAccessChange(
                            recordOption.key,
                            event.target.checked ? 'all' : 'own',
                          )
                        }
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground/50" aria-label="Not applicable">
                        —
                      </span>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        {showFeatureAccess ? (
          <span className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            Edit always includes view access
          </span>
        ) : null}
        {showRecordsColumn ? (
          <span>
            All records checked means this person can see every record. Clear it for own records only.
          </span>
        ) : null}
        {showFeatureAccess ? (
          <span className="ml-auto font-medium text-foreground">
            {fullAccess ? 'All pages enabled' : `${enabledFeatureCount} of ${PERMISSION_OPTIONS.length} pages enabled`}
          </span>
        ) : null}
      </div>

      {showFeatureAccess && fullAccess ? (
        <p className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5 text-xs text-muted-foreground">
          <FileText className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
          Use the All records column to limit data exposure while keeping every page available.
        </p>
      ) : null}

    </div>
  );

  return embedded ? (
    <div aria-label="Page and record permissions">{content}</div>
  ) : (
    <section aria-label="Page and record permissions">{content}</section>
  );
}
