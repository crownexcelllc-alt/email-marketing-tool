import type { LucideIcon } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type StatAccent = 'sky' | 'violet' | 'emerald' | 'amber';

// Inline gradients survive the light-mode normalization layer (which strips
// Tailwind gradient utilities), so the icon chips stay vivid on white.
const ACCENTS: Record<StatAccent, { from: string; to: string; glow: string }> = {
  sky: { from: '#0ea5e9', to: '#2563eb', glow: 'rgba(37,99,235,0.18)' },
  violet: { from: '#8b5cf6', to: '#6d28d9', glow: 'rgba(124,58,237,0.18)' },
  emerald: { from: '#10b981', to: '#059669', glow: 'rgba(5,150,105,0.18)' },
  amber: { from: '#f59e0b', to: '#ea580c', glow: 'rgba(234,88,12,0.18)' },
};

interface StatCardProps {
  label: string;
  value: string;
  helper?: string;
  icon: LucideIcon;
  accent?: StatAccent;
  className?: string;
}

export function StatCard({
  label,
  value,
  helper,
  icon: Icon,
  accent = 'sky',
  className,
}: StatCardProps) {
  const theme = ACCENTS[accent];

  return (
    <Card
      className={cn(
        'group relative overflow-hidden border-zinc-800 bg-zinc-900/70 text-zinc-100 transition-shadow hover:shadow-lg',
        className,
      )}
    >
      {/* Soft accent glow in the corner. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl"
        style={{ background: theme.glow }}
      />
      <CardContent className="relative p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundImage: `linear-gradient(135deg, ${theme.from}, ${theme.to})` }}
          >
            <Icon className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-3 text-2xl font-semibold tracking-tight text-zinc-100">{value}</div>
        {helper && <p className="mt-1 text-xs text-zinc-500">{helper}</p>}
      </CardContent>
    </Card>
  );
}
