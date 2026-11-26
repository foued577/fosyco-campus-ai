/** Logo FoSyCo Campus AI : deux bulles de dialogue qui se répondent. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--color-ink)" />
      <path d="M14 16h22a8 8 0 0 1 8 8v8a8 8 0 0 1-8 8H24l-8 7v-7.4A8 8 0 0 1 14 32z" fill="var(--brand)" />
      <path d="M50 28H32a6 6 0 0 0-6 6v6a6 6 0 0 0 6 6h10l7 6v-6.3A6 6 0 0 0 52 40v-6a6 6 0 0 0-2-6z" fill="var(--brand-accent)" />
    </svg>
  );
}
export function Logo({ compact = false, name, logoUrl }: { compact?: boolean; name?: string; logoUrl?: string | null }) {
  if (logoUrl) return <span className="flex items-center gap-2.5"><img src={logoUrl} alt={name ?? ''} className="h-8 max-w-[140px] object-contain" />{!compact && name && <span className="font-display font-bold">{name}</span>}</span>;
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      {!compact && (
        <span className="leading-none">
          <span className="block font-display text-[1.05rem] font-extrabold tracking-tight">{name ?? <>FoSyCo <span className="font-medium">Campus AI</span></>}</span>
        </span>
      )}
    </span>
  );
}
