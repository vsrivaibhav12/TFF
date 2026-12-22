export interface TrendPoint { asOf: string; owed: number; overdue: number; d90Plus: number }

const W = 640;
const H = 220;
const PAD = { top: 12, right: 12, bottom: 24, left: 52 };

const SERIES: Array<{ key: 'owed' | 'overdue' | 'd90Plus'; label: string; color: string }> = [
  { key: 'owed', label: 'Owed', color: '#0D9488' },
  { key: 'overdue', label: 'Overdue', color: '#CA8A04' },
  { key: 'd90Plus', label: 'Over 90 days', color: '#DC2626' },
];

const short = (v: number) => (v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));

/** Owed, overdue and over-90-day amounts over time, one point per sync. Plain SVG, no chart library. */
export function TrendChart({ points }: { points: TrendPoint[] }) {
  if (points.length < 2) {
    return <p className="py-8 text-center text-sm text-slate-500">The trend appears after syncs on two or more different days.</p>;
  }
  const max = Math.max(1, ...points.map((p) => p.owed));
  const x = (i: number) => PAD.left + (i / (points.length - 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const last = points[points.length - 1];

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" role="img" aria-label={`Amount owed, overdue and over 90 days across ${points.length} syncs. Latest: owed ${short(last.owed)}, overdue ${short(last.overdue)}, over 90 days ${short(last.d90Plus)}.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#E4E4E7" strokeDasharray="3 3" />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#71717A">{short(t)}</text>
          </g>
        ))}
        <text x={PAD.left} y={H - 6} fontSize="11" fill="#71717A">{points[0].asOf}</text>
        <text x={W - PAD.right} y={H - 6} textAnchor="end" fontSize="11" fill="#71717A">{last.asOf}</text>
        {SERIES.map((s) => (
          <polyline
            key={s.key}
            fill="none"
            stroke={s.color}
            strokeWidth="2"
            strokeLinejoin="round"
            points={points.map((p, i) => `${x(i).toFixed(1)},${y(p[s.key]).toFixed(1)}`).join(' ')}
          />
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}</span>
        ))}
      </figcaption>
    </figure>
  );
}
