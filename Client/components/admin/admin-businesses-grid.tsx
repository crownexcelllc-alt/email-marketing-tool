import Link from 'next/link';
import { Building2, LogIn, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ROUTES } from '@/lib/constants/routes';
import type { AdminBusinessSummary } from '@/lib/types/admin';

interface AdminBusinessesGridProps {
  businesses: AdminBusinessSummary[];
  isLoading: boolean;
  deletingId: string | null;
  switchingId: string | null;
  onLogin: (business: AdminBusinessSummary) => void;
  onDelete: (business: AdminBusinessSummary) => void;
}

function formatDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
}

function LoadingCards() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <Card key={index} className="border-border bg-card shadow-sm">
          <CardContent className="space-y-5 p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-lg bg-muted" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-40 bg-muted" />
                <Skeleton className="h-3 w-20 bg-muted" />
              </div>
            </div>
            <Skeleton className="h-16 w-full bg-muted" />
            <div className="flex gap-2">
              <Skeleton className="h-9 flex-1 bg-muted" />
              <Skeleton className="h-9 flex-1 bg-muted" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function AdminBusinessesGrid({
  businesses,
  isLoading,
  deletingId,
  switchingId,
  onLogin,
  onDelete,
}: AdminBusinessesGridProps) {
  if (isLoading) return <LoadingCards />;

  if (businesses.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-5 py-12 text-center">
        <Building2 className="mx-auto h-7 w-7 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium text-foreground">No businesses yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Registered businesses will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {businesses.map((business) => (
        <Card
          key={business.id}
          className="h-full border-border bg-card text-card-foreground shadow-sm transition-shadow hover:shadow-md"
        >
          <CardContent className="flex h-full flex-col gap-4 p-4 sm:p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
                <Building2 className="h-5 w-5 text-muted-foreground" />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <h3 className="truncate text-sm font-semibold text-foreground" title={business.name}>
                  {business.name}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {business.memberCount} {business.memberCount === 1 ? 'user' : 'users'}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-mr-2 -mt-2 shrink-0 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                aria-label={`Delete business ${business.name}`}
                title="Delete business and its data"
                disabled={deletingId === business.id}
                onClick={() => onDelete(business)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/50 p-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Owner</p>
                <p className="mt-1 truncate text-sm text-foreground">
                  {business.ownerName ?? 'No owner listed'}
                </p>
                {business.ownerEmail ? (
                  <p className="truncate text-xs text-muted-foreground" title={business.ownerEmail}>
                    {business.ownerEmail}
                  </p>
                ) : null}
              </div>
              <div className="min-w-0 text-right">
                <p className="text-xs text-muted-foreground">Registered</p>
                <p className="mt-1 text-sm text-foreground">{formatDate(business.createdAt)}</p>
              </div>
            </div>

            <div className="mt-auto flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-w-0 flex-1 border-border bg-background text-foreground hover:bg-accent"
                asChild
              >
                <Link href={`${ROUTES.dashboard.admin}/businesses/${business.id}`}>
                  Manage
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                className="min-w-0 flex-1"
                disabled={switchingId === business.id}
                onClick={() => onLogin(business)}
              >
                <LogIn className="mr-1.5 h-3.5 w-3.5" />
                {switchingId === business.id ? 'Opening...' : 'Login'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
