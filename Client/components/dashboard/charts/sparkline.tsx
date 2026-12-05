'use client';

import { Area, AreaChart, ResponsiveContainer } from 'recharts';

interface SparklineProps {
  values: number[];
  color: string;
  /** Unique id for the gradient def (two sparklines can't share one). */
  gradientId: string;
}

/** A tiny, axis-less trend line for a stat card. Falls back to a flat baseline
 *  when there aren't enough points to draw a meaningful shape. */
export function Sparkline({ values, color, gradientId }: SparklineProps) {
  const data =
    values.length >= 2
      ? values.map((v, i) => ({ i, v }))
      : [
          { i: 0, v: values[0] ?? 0 },
          { i: 1, v: values[0] ?? 0 },
        ];

  return (
    <div className="h-9 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.4} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={1.75}
            fill={`url(#${gradientId})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
