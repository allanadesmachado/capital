"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./Logo";
import { useFinance } from "./FinanceProvider";

const NAV = [
  { href: "/chat", label: "Assistente", icon: "M4 5h16v11H8l-4 4z" },
  { href: "/visao-geral", label: "Visão geral", icon: "M4 19V9m6 10V5m6 14v-7m4 7H2" },
  { href: "/metas", label: "Metas financeiras", icon: "M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5m-5-1a1 1 0 1 0 1 1M21 3l-8 8", highlight: true },
  { href: "/movimentacoes", label: "Movimentações", icon: "M4 7h13l-3-3M20 17H7l3 3" },
  { href: "/patrimonio", label: "Patrimônio", icon: "M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6" },
  { href: "/insights", label: "Insights da IA", icon: "M12 3v2m6.4.6-1.4 1.4M21 12h-2M5 12H3m3.6-5.4L5.2 5.2M9 18h6m-5 3h4m-2-15a5 5 0 0 0-3 9v1h6v-1a5 5 0 0 0-3-9z" },
  { href: "/planejamento", label: "Planejamento", icon: "M3 17l6-6 4 4 8-8M15 7h6v6" },
  { href: "/configuracoes", label: "Configurações", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8-3 2-1-2-4-2 1-2-1-1-2H9L8 4 6 5 4 4 2 8l2 1v2l-2 1 2 4 2-1 2 1 1 2h6l1-2 2-1 2 1 2-4-2-1z" },
];

const MOBILE = ["/chat", "/visao-geral", "/metas", "/movimentacoes", "/configuracoes"];

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function ScopeSwitch() {
  const { data, scope, setScope } = useFinance();
  if (!data) return null;
  const opts = [{ id: "all", name: "Consolidado" }, ...data.entities];
  return (
    <div className="inline-flex rounded-full border border-line bg-card p-0.5 text-[13px]">
      {opts.map((o) => (
        <button key={o.id} onClick={() => setScope(o.id)}
          className={`px-3 py-1 rounded-full transition ${scope === o.id ? "bg-ink text-paper" : "text-ink-2 hover:text-ink"}`}>
          {o.name}
        </button>
      ))}
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { sb, error } = useFinance();
  const active = (href: string) => path === href || path.startsWith(href + "/");

  async function logout() {
    await sb.auth.signOut();
    router.replace("/login");
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="hidden md:flex flex-col border-r border-line px-4 py-6 sticky top-0 h-screen">
        <Link href="/chat" className="px-2"><Logo /></Link>
        <nav className="mt-10 flex flex-col gap-0.5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href}
              className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${active(n.href) ? "bg-card border border-line text-ink" : "text-ink-2 hover:text-ink border border-transparent"} ${n.highlight ? "font-medium" : ""}`}>
              <span className={n.highlight ? "text-gold" : ""}><Icon d={n.icon} /></span>
              {n.label}
              {n.highlight && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-gold" />}
            </Link>
          ))}
        </nav>
        <button onClick={logout} className="mt-auto text-left text-xs text-ink-3 hover:text-ink px-3">Sair</button>
      </aside>

      <div className="min-w-0 pb-20 md:pb-0">
        {error && <div className="m-4 rounded-xl bg-[#f4e4dc] text-neg text-sm px-4 py-2">Não foi possível carregar os dados: {error}</div>}
        {children}
      </div>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur border-t border-line grid grid-cols-5">
        {NAV.filter((n) => MOBILE.includes(n.href)).map((n) => (
          <Link key={n.href} href={n.href} className={`flex flex-col items-center gap-1 py-2.5 text-[10px] ${active(n.href) ? "text-ink" : "text-ink-3"}`}>
            <span className={n.highlight ? "text-gold" : ""}><Icon d={n.icon} /></span>
            {n.label.split(" ")[0]}
          </Link>
        ))}
      </nav>
    </div>
  );
}
