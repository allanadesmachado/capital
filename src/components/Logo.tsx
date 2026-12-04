export function Logo({ size = 22 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <rect x="1" y="1" width="22" height="22" rx="7" fill="var(--ink)" />
        <path d="M7 15.5 L10.5 11.5 L13 13.5 L17 8.5" stroke="var(--paper)" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="17" cy="8.5" r="1.4" fill="var(--gold)" />
      </svg>
      <span className="tracking-[0.28em] text-[13px] font-semibold">CAPITAL</span>
    </span>
  );
}
