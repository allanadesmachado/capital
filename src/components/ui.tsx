"use client";
import { useEffect } from "react";
import { brl } from "@/lib/finance";

export function Money({ value, className = "", signed = false }: { value: number; className?: string; signed?: boolean }) {
  const s = signed && value > 0 ? "+" : "";
  return <span className={`num ${className}`}>{s}{brl(value)}</span>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "pos" | "neg" | "warn" }) {
  const color = tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : tone === "warn" ? "text-warn" : "";
  return (
    <div className="panel p-4 md:p-5">
      <div className="eyebrow">{label}</div>
      <div className={`mt-2 text-xl md:text-2xl num ${color}`}>{value}</div>
      {hint && <div className="text-xs text-ink-3 mt-1">{hint}</div>}
    </div>
  );
}

export function Progress({ value, tone = "accent" }: { value: number; tone?: "accent" | "warn" | "neg" | "gold" }) {
  const c = tone === "warn" ? "bg-warn" : tone === "neg" ? "bg-neg" : tone === "gold" ? "bg-gold" : "bg-accent";
  return (
    <div className="h-1.5 rounded-full bg-paper-2 overflow-hidden">
      <div className={`h-full rounded-full ${c} transition-all duration-700`} style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="display text-4xl md:text-5xl mt-1">{title}</h1>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px] grid place-items-end md:place-items-center" onClick={onClose}>
      <div className="panel w-full md:max-w-lg max-h-[90vh] overflow-y-auto p-6 rounded-b-none md:rounded-b-[18px] fade-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="display text-2xl">{title}</h2>
          <button onClick={onClose} className="text-ink-3 hover:text-ink text-xl leading-none" aria-label="Fechar">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="panel p-8 text-center">
      <div className="display text-2xl">{title}</div>
      {children && <div className="text-sm text-ink-2 mt-2 max-w-md mx-auto">{children}</div>}
    </div>
  );
}

export function Loading() {
  return <div className="dot-pulse py-10 text-center"><span /><span /><span /></div>;
}

export const HEALTH_LABEL: Record<string, { label: string; cls: string }> = {
  em_dia: { label: "Em dia", cls: "bg-accent-soft text-accent" },
  atrasada: { label: "Atrasada", cls: "bg-[#f4e4dc] text-neg" },
  concluida: { label: "Concluída", cls: "bg-[#efe6cf] text-gold" },
  pausada: { label: "Pausada", cls: "bg-paper-2 text-ink-3" },
  sem_prazo: { label: "Sem prazo", cls: "bg-paper-2 text-ink-2" },
};

export function Pill({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] ${className}`}>{children}</span>;
}
