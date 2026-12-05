'use client';

import { PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer } from 'recharts';

interface RateGaugeProps {
  label: string;
  /** 0–100 */
  value: number;
  helper?: string;
  color: string;
}

/**
 * A single animated radial gauge for a percentage rate. Reads as a stat tile
 * (headline number) with a visual ring — the value is always shown as text, so
 * identity never relies on color alone.
 */
export function RateGauge({ label, value, helper, color }: RateGaugeProps) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));

  return (
    <div className="flex flex-col items-center">
      <div className="relative h-28 w-28">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart
            data={[{ value: pct }]}
            innerRadius="74%"
            outerRadius="100%"
            startAngle={90}
            endAngle={-270}
            barSize={9}
          >
            <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
            <RadialBar
              background={{ fill: '#eef2f7' }}
              dataKey="value"
              cornerRadius={9}
              fill={color}
            />
          </RadialBarChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-lg font-semibold tabular-nums text-zinc-900">
            {pct.toFixed(1)}%
          </span>
        </div>
      </div>
      <p className="mt-1 text-center text-xs font-medium text-zinc-700">{label}</p>
      {helper && <p className="text-center text-[11px] text-muted-foreground">{helper}</p>}
    </div>
  );
}
