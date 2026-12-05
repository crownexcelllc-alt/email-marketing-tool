'use client';

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';

export interface ChannelDatum {
  name: string;
  value: number;
  color: string;
}

interface ChannelDonutChartProps {
  data: ChannelDatum[];
}

/**
 * Part-to-whole share of sends across channels (Email vs WhatsApp). Center
 * shows the total; a labelled legend below carries identity + the raw counts,
 * so the ring is never the only way to read it.
 */
export function ChannelDonutChart({ data }: ChannelDonutChartProps) {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const hasData = total > 0;
  const chartData = hasData ? data : [{ name: 'No sends yet', value: 1, color: '#e5e7eb' }];

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="name"
              innerRadius="64%"
              outerRadius="92%"
              paddingAngle={hasData ? 3 : 0}
              stroke="none"
            >
              {chartData.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            {hasData && (
              <Tooltip
                contentStyle={{
                  borderRadius: 10,
                  border: '1px solid #e5e7eb',
                  fontSize: 12,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
                }}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums text-zinc-900">
            {total.toLocaleString()}
          </span>
          <span className="text-xs text-zinc-600">total sends</span>
        </div>
      </div>

      <div className="flex w-full flex-col gap-2">
        {data.map((d) => (
          <div key={d.name} className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-zinc-700">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: d.color }}
              />
              {d.name}
            </span>
            <span className="font-medium tabular-nums text-zinc-900">
              {d.value.toLocaleString()}
              <span className="ml-1 text-xs font-normal text-zinc-500">
                {hasData ? `${Math.round((d.value / total) * 100)}%` : '0%'}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
