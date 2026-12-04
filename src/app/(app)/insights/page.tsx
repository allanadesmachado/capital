import Link from "next/link";
import { PageHeader } from "@/components/ui";

export default function Insights() {
  return (
    <div className="max-w-3xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow="Fase 2" title="Insights da IA" />
      <div className="panel p-6 space-y-3 text-sm text-ink-2">
        <p>Os insights automáticos chegam na próxima fase, quando houver algumas semanas de dados reais. Cada um vai trazer o que foi identificado, os dados que justificam, por que importa, a oportunidade e uma ação prática.</p>
        <p>Enquanto isso, você já pode pedir análises no assistente com seus dados atuais, por exemplo: &quot;Qual categoria aumentou mais este mês?&quot; ou &quot;Estou gastando mais do que deveria?&quot;.</p>
        <Link href="/chat" className="btn btn-primary w-fit">Perguntar ao assistente</Link>
      </div>
    </div>
  );
}
