'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { canEditFeature, hasPermission, type Permission } from '@/lib/constants/permissions';
import { ROUTES } from '@/lib/constants/routes';
import { useAuthStore } from '@/lib/stores/auth-store';

const ROUTE_PERMISSIONS: Array<{ prefix: string; permission: Permission }> = [
  { prefix: ROUTES.dashboard.senderAccounts, permission: 'sender_accounts' },
  { prefix: ROUTES.dashboard.warmup, permission: 'warmup' },
  { prefix: ROUTES.dashboard.verify, permission: 'email_verifier' },
  { prefix: ROUTES.dashboard.inbox, permission: 'inbox' },
  { prefix: ROUTES.dashboard.contacts, permission: 'contacts' },
  { prefix: ROUTES.dashboard.segments, permission: 'segments' },
  { prefix: ROUTES.dashboard.templates, permission: 'templates' },
  { prefix: ROUTES.dashboard.campaigns, permission: 'campaigns' },
  { prefix: ROUTES.dashboard.analytics, permission: 'analytics' },
  { prefix: ROUTES.dashboard.history, permission: 'history' },
  { prefix: ROUTES.dashboard.team, permission: 'team' },
  { prefix: ROUTES.dashboard.settings, permission: 'settings' },
];

export function FeatureRouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const route = ROUTE_PERMISSIONS.find(
    (entry) => pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`),
  );
  const isTemplateEditorRoute =
    pathname === `${ROUTES.dashboard.templates}/new` ||
    /^\/dashboard\/templates\/[^/]+\/edit$/.test(pathname) ||
    /^\/dashboard\/templates\/library\/[^/]+\/use$/.test(pathname);

  if (!route || !hasPermission(user, route.permission)) {
    if (!route) return children;

    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <h2 className="text-base font-semibold">You don&apos;t have access to this page</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Ask a business administrator to grant access to this feature.
        </p>
        <Link
          className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          href={ROUTES.dashboard.root}
        >
          Go to dashboard
        </Link>
      </section>
    );
  }

  if (route.permission === 'templates' && isTemplateEditorRoute && !canEditFeature(user, 'templates')) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <h2 className="text-base font-semibold">Editing is unavailable</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Your account can view templates but cannot create or edit them.
        </p>
        <Link
          className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          href={ROUTES.dashboard.templates}
        >
          Back to templates
        </Link>
      </section>
    );
  }

  // Full-height pages (inbox mail client) need the height chain to reach the
  // page itself, otherwise the inner lists cannot scroll on their own.
  const isFullHeightRoute =
    pathname === ROUTES.dashboard.inbox ||
    pathname === '/dashboard/templates/new' ||
    /^\/dashboard\/templates\/[a-f\d]{24}(?:\/edit)?$/i.test(pathname);

  return (
    <div
      className={
        isFullHeightRoute
          ? 'flex h-full min-h-0 flex-col [&>*:last-child]:min-h-0 [&>*:last-child]:flex-1'
          : 'space-y-4'
      }
    >
      {!canEditFeature(user, route.permission) ? (
        <div className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          View-only access is enabled for this page. Changes and actions that modify business data are unavailable.
        </div>
      ) : null}
      {children}
    </div>
  );
}
