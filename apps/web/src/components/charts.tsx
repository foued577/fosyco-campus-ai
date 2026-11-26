import { useI18n } from '../lib/i18n';

/** Graphiques SVG légers (aucune bibliothèque externe). Les données viennent toujours de l'API. */
export function LineChart({ points, height = 180, max = 100 }: { points: { label: string; value: number | null }[]; height?: number; max?: number }) {
  const { dir } = useI18n();
  const valid = points.filter((p) => p.value !== null);
  if (valid.length === 0) return null;
  const W = 600; const H = height; const pad = 28;
  const xs = (i: number) => pad + (points.length === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (points.length - 1));
  const ys = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const path = points.map((p, i) => (p.value === null ? '' : `${i === 0 ? 'M' : 'L'}${xs(i)},${ys(p.value)}`)).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={points.map((p) => `${p.label}: ${p.value ?? '—'}`).join(', ')} style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : undefined }}>
      {[0, 25, 50, 75, 100].map((g) => <g key={g}><line x1={pad} x2={W - pad} y1={ys(g)} y2={ys(g)} stroke="var(--color-line)" strokeDasharray={g === 0 ? '' : '3 4'} /><text x={4} y={ys(g) + 4} fontSize="11" fill="var(--color-ink-soft)" style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : undefined, transformOrigin: '12px 0', transformBox: 'fill-box' }}>{g}</text></g>)}
      <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => p.value !== null && <circle key={i} cx={xs(i)} cy={ys(p.value)} r="4.5" fill="var(--color-surface)" stroke="var(--brand)" strokeWidth="2.5"><title>{`${p.label} : ${p.value}`}</title></circle>)}
    </svg>
  );
}

export function Bars({ items, max = 100, unit = '' }: { items: { label: string; value: number; sub?: string }[]; max?: number; unit?: string }) {
  const m = Math.max(max, ...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate">{i.label}</span><span className="tabular-nums font-bold">{i.value}{unit}{i.sub && <span className="font-normal text-ink-soft"> · {i.sub}</span>}</span></div>
          <div className="h-2 rounded-full bg-line/70"><div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${(i.value / m) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function Columns({ items, height = 160 }: { items: { label: string; value: number }[]; height?: number }) {
  const m = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="flex items-end gap-1.5" style={{ height }} role="img" aria-label={items.map((i) => `${i.label}: ${i.value}`).join(', ')}>
      {items.map((i) => (
        <div key={i.label} className="group flex flex-1 flex-col items-center justify-end gap-1" title={`${i.label} : ${i.value}`}>
          <span className="text-[0.7rem] tabular-nums text-ink-soft">{i.value}</span>
          <div className="w-full max-w-10 rounded-t-md bg-[var(--brand)]/85 group-hover:bg-[var(--brand)]" style={{ height: `${(i.value / m) * (height - 36)}px`, minHeight: i.value ? 3 : 0 }} />
          <span className="max-w-full truncate text-[0.7rem] text-ink-soft">{i.label}</span>
        </div>
      ))}
    </div>
  );
}
