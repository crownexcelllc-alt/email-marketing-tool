'use client';

import type { ReactNode } from 'react';
import type { WorkspaceDataAccess } from '@/lib/types/team';
import {
  FeatureAccessPicker,
  type FeatureAccessPickerProps,
  type FeatureDataAccessOption,
} from '@/components/settings/feature-access-picker';

export type AccessControlDataOption = FeatureDataAccessOption;

const DEFAULT_DATA_ACCESS_OPTIONS: readonly AccessControlDataOption[] = [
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

export interface AccessControlPanelProps
  extends Omit<FeatureAccessPickerProps, 'disabled' | 'embedded'> {
  dataAccess?: WorkspaceDataAccess;
  onDataAccessChange?: (dataAccess: WorkspaceDataAccess) => void;
  dataAccessOptions?: readonly AccessControlDataOption[];
  disabled?: boolean;
  dataVisibilityDisabled?: boolean;
  dataVisibilityEmptyText?: string;
  title?: string;
  description?: string;
  showDataVisibility?: boolean;
  showFeatureAccess?: boolean;
  children?: ReactNode;
}

export function AccessControlPanel({
  permissions,
  onPermissionsChange,
  fullAccess,
  onFullAccessChange,
  dataAccess,
  onDataAccessChange,
  dataAccessOptions = DEFAULT_DATA_ACCESS_OPTIONS,
  disabled = false,
  dataVisibilityDisabled = false,
  dataVisibilityEmptyText = 'Select a business to configure record visibility.',
  title = 'Access control',
  description = 'Choose the pages this person can open, the actions they can take, and the records they can see.',
  showDataVisibility = true,
  showFeatureAccess = true,
  children,
}: AccessControlPanelProps) {
  const shouldRenderPermissions = showFeatureAccess || showDataVisibility;

  return (
    <section
      className="space-y-4 rounded-xl border border-border bg-muted/40 p-3.5 sm:p-4"
      aria-label={title}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {showFeatureAccess ? (
            <span className="rounded-full border border-border bg-background px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Unified permissions
            </span>
          ) : null}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{description}</p>
      </div>

      {shouldRenderPermissions ? (
        <FeatureAccessPicker
          fullAccess={fullAccess}
          onFullAccessChange={onFullAccessChange}
          permissions={permissions}
          onPermissionsChange={onPermissionsChange}
          dataAccess={dataAccess}
          onDataAccessChange={onDataAccessChange}
          dataAccessOptions={dataAccessOptions}
          dataVisibilityDisabled={dataVisibilityDisabled}
          dataVisibilityEmptyText={dataVisibilityEmptyText}
          disabled={disabled}
          showFeatureAccess={showFeatureAccess}
          showDataVisibility={showDataVisibility}
          embedded
        />
      ) : null}

      {children}
    </section>
  );
}
