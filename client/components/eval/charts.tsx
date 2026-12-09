"use client";

export const PALETTE = ["#1d76bc", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#06b6d4", "#ec4899", "#64748b"];

export interface Series {
  name: string;
  color: string;
  values: number[];
}

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-zinc-400">
      {items.map(item => (
        <span key={item.name} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />
          {item.name}
        </span>
      ))}
    </div>
  );
}

export function GroupedBars({ categories, series, max = 1, format = pct, height = 220 }: { categories: string[]; series: Series[]; max?: number; format?: (value: number) => string; height?: number }) {
  const width = Math.max(320, categories.length * (series.length * 26 + 28) + 48);
  const top = 16;
  const bottom = 44;
  const plot = height - top - bottom;
  const group = (width - 40) / Math.max(categories.length, 1);
  const bar = Math.min(26, (group - 14) / series.length);
  return (
    <div className="overflow-x-auto thin-scrollbar">
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" className="text-slate-500 dark:text-zinc-400">
        {[0, 0.25, 0.5, 0.75, 1].map(tick => {
          const y = top + plot - tick * plot;
          return (
            <g key={tick}>
              <line x1={36} x2={width} y1={y} y2={y} stroke="currentColor" strokeOpacity={0.15} />
              <text x={32} y={y + 3} textAnchor="end" fontSize={10} fill="currentColor">{Math.round(tick * max * 100)}%</text>
            </g>
          );
        })}
        {categories.map((category, ci) => {
          const x0 = 40 + ci * group + (group - bar * series.length) / 2;
          return (
            <g key={category}>
              {series.map((s, si) => {
                const value = s.values[ci] ?? 0;
                const h = Math.max(0, Math.min(value / max, 1)) * plot;
                return (
                  <g key={s.name}>
                    <rect x={x0 + si * bar} y={top + plot - h} width={bar - 2} height={h} rx={3} fill={s.color}>
                      <title>{`${category} · ${s.name}: ${format(value)}`}</title>
                    </rect>
                    {series.length <= 2 && <text x={x0 + si * bar + (bar - 2) / 2} y={top + plot - h - 4} textAnchor="middle" fontSize={9} fill="currentColor">{Math.round(value * 100)}</text>}
                  </g>
                );
              })}
              <text x={40 + ci * group + group / 2} y={height - 24} textAnchor="middle" fontSize={10} fill="currentColor">{category.length > 14 ? `${category.slice(0, 13)}…` : category}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function LineChart({ xs, series, height = 220 }: { xs: string[]; series: Series[]; height?: number }) {
  const width = 420;
  const left = 40;
  const top = 16;
  const bottom = 30;
  const plotW = width - left - 16;
  const plotH = height - top - bottom;
  const x = (i: number) => left + (xs.length === 1 ? plotW / 2 : (i / (xs.length - 1)) * plotW);
  const y = (value: number) => top + plotH - Math.min(Math.max(value, 0), 1) * plotH;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full text-slate-500 dark:text-zinc-400" role="img">
      {[0, 0.25, 0.5, 0.75, 1].map(tick => (
        <g key={tick}>
          <line x1={left} x2={width - 12} y1={y(tick)} y2={y(tick)} stroke="currentColor" strokeOpacity={0.15} />
          <text x={left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="currentColor">{Math.round(tick * 100)}%</text>
        </g>
      ))}
      {xs.map((label, i) => <text key={label} x={x(i)} y={height - 10} textAnchor="middle" fontSize={10} fill="currentColor">{label}</text>)}
      {series.map(s => (
        <g key={s.name}>
          <polyline fill="none" stroke={s.color} strokeWidth={2.5} points={s.values.map((value, i) => `${x(i)},${y(value)}`).join(" ")} />
          {s.values.map((value, i) => (
            <g key={i}>
              <circle cx={x(i)} cy={y(value)} r={4} fill={s.color}><title>{`${s.name} @${xs[i]}: ${pct(value)}`}</title></circle>
              <text x={x(i)} y={y(value) - 8} textAnchor="middle" fontSize={9} fill="currentColor">{(value * 100).toFixed(1)}</text>
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

export function Donut({ slices, size = 180, centerLabel }: { slices: { name: string; value: number; color: string }[]; size?: number; centerLabel?: string }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const radius = size / 2 - 14;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeOpacity={0.08} strokeWidth={24} />
          {total > 0 && slices.filter(slice => slice.value > 0).map(slice => {
            const length = (slice.value / total) * circumference;
            const circle = (
              <circle key={slice.name} cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={slice.color} strokeWidth={24} strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset}>
                <title>{`${slice.name}: ${slice.value} (${((slice.value / total) * 100).toFixed(1)}%)`}</title>
              </circle>
            );
            offset += length;
            return circle;
          })}
        </g>
        <text x="50%" y="48%" textAnchor="middle" fontSize={22} fontWeight={700} fill="currentColor">{total}</text>
        <text x="50%" y="62%" textAnchor="middle" fontSize={10} fill="currentColor" opacity={0.6}>{centerLabel ?? "queries"}</text>
      </svg>
      <ul className="space-y-1 text-sm">
        {slices.map(slice => (
          <li key={slice.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: slice.color }} />
            <span className="text-slate-700 dark:text-zinc-300">{slice.name}</span>
            <span className="ml-auto pl-3 tabular-nums text-slate-500 dark:text-zinc-400">{slice.value} · {total ? ((slice.value / total) * 100).toFixed(0) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MeterRow({ label, value, n, color = "#1d76bc" }: { label: string; value: number; n: number; color?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
      <span className="truncate text-slate-700 dark:text-zinc-300" title={label}>{label}</span>
      <span className="tabular-nums text-slate-500 dark:text-zinc-400">{pct(value)} <span className="text-xs opacity-70">n={n}</span></span>
      <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800">
        <div className="h-full rounded-full" style={{ width: `${value * 100}%`, background: color }} />
      </div>
    </div>
  );
}
