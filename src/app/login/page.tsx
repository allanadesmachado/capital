"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Logo } from "@/components/Logo";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const sb = supabaseBrowser();
    if (mode === "in") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) setMsg(error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : error.message);
      else { router.replace("/chat"); router.refresh(); }
    } else {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
      if (error) setMsg(error.message);
      else if (data.session) { router.replace("/chat"); router.refresh(); }
      else setMsg("Conta criada. Confirme pelo link que enviamos para o seu e-mail e depois entre.");
    }
    setBusy(false);
  }

  return (
    <main className="min-h-screen grid place-items-center px-6">
      <div className="w-full max-w-sm fade-in">
        <Logo size={28} />
        <h1 className="display text-4xl mt-10 leading-tight">Seu dinheiro, com estratégia.</h1>
        <p className="text-ink-2 mt-3 text-sm">Uma inteligência financeira pessoal que organiza, planeja e ajuda você a construir patrimônio.</p>
        <form onSubmit={submit} className="mt-8 space-y-3">
          <label className="field">E-mail<input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
          <label className="field">Senha<input className="input" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "in" ? "current-password" : "new-password"} /></label>
          {msg && <p className="text-sm text-ink-2 bg-paper-2 rounded-xl px-3 py-2">{msg}</p>}
          <button className="btn btn-primary w-full justify-center py-3" disabled={busy}>{busy ? "Aguarde…" : mode === "in" ? "Entrar" : "Criar conta"}</button>
        </form>
        <button className="text-sm text-ink-3 mt-4 hover:text-ink" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(null); }}>
          {mode === "in" ? "Primeiro acesso? Criar conta" : "Já tenho conta"}
        </button>
      </div>
    </main>
  );
}
