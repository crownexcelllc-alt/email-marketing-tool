'use client';

interface SemiGaugeProps {
  /** 0–100 */
  value: number;
  label: string;
  sublabel?: string;
  color?: string;
  gradientId?: string;
}

const CX = 100;
const CY = 100;
const R = 80;
const ARC_LENGTH = Math.PI * R; // semicircle

/**
 * A half-circle score dial. The value is always shown as text in the middle,
 * so it never relies on the arc alone. Tuned for light cards.
 */
export function SemiGauge({
  value,
  label,
  sublabel,
  color = '#10b981',
  gradientId = 'gaugeStroke',
}: SemiGaugeProps) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const filled = (pct / 100) * ARC_LENGTH;

  const theta = Math.PI * (1 - pct / 100); // 180°→0° as value grows
  const knobX = CX + R * Math.cos(theta);
  const knobY = CY - R * Math.sin(theta);

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-full max-w-[220px]">
        <svg viewBox="0 0 200 118" className="w-full">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={color} stopOpacity={0.6} />
              <stop offset="100%" stopColor={color} />
            </linearGradient>
          </defs>
          <path
            d={`M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`}
            fill="none"
            stroke="rgba(17,24,39,0.08)"
            strokeWidth={12}
            strokeLinecap="round"
          />
          <path
            d={`M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={12}
            strokeLinecap="round"
            strokeDasharray={`${filled} ${ARC_LENGTH}`}
          />
          <circle cx={knobX} cy={knobY} r={7} fill="#ffffff" stroke={color} strokeWidth={2} />
          <circle cx={knobX} cy={knobY} r={3} fill={color} />
          <text
            x={CX}
            y={86}
            textAnchor="middle"
            style={{ fontSize: 30, fontWeight: 600, fill: '#111827' }}
          >
            {Math.round(pct)}
          </text>
          <text x={CX} y={104} textAnchor="middle" style={{ fontSize: 11, fill: 'rgba(17,24,39,0.45)' }}>
            / 100
          </text>
        </svg>
      </div>
      <p className="mt-1 text-sm font-medium text-gray-900">{label}</p>
      {sublabel && <p className="text-xs text-gray-500">{sublabel}</p>}
    </div>
  );
}
