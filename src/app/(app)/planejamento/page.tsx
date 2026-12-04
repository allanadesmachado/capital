import Link from "next/link";
import { PageHeader } from "@/components/ui";

export default function Planning() {
  return (
    <div className="max-w-3xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow="Fase 2" title="Planejamento" />
      <div className="panel p-6 space-y-3 text-sm text-ink-2">
        <p>As projeções de saldo até o fim do mês, capacidade de poupança e evolução patrimonial em cenários conservador, realista e otimista entram na próxima fase, separando sempre dados reais de projeções.</p>
        <p>Já disponível hoje: o simulador de cada meta (em Metas financeiras) e, no assistente, perguntas como &quot;Se eu guardar R$ 500 a mais por mês, quando atinjo minhas metas?&quot; ou &quot;Posso comprar um computador de R$ 5 mil?&quot;.</p>
        <div className="flex gap-2"><Link href="/metas" className="btn btn-ghost">Abrir metas</Link><Link href="/chat" className="btn btn-primary">Perguntar ao assistente</Link></div>
      </div>
    </div>
  );
}
