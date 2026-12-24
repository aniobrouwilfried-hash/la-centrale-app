"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Field, Input, Logo } from "@/components/ui";
import { errMsg, supabase } from "@/lib/supabase";
import { isValidPhone, phoneToLogin } from "@/lib/phone";
import { homeFor, type Role } from "@/lib/session";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(params.get("desactive") ? "Ce compte est désactivé. Contactez LA CENTRALE." : "");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isValidPhone(phone)) return setError("Numéro invalide : 10 chiffres, par exemple 0701020304.");
    setBusy(true);
    try {
      const sb = supabase();
      const { data, error } = await sb.auth.signInWithPassword({ email: phoneToLogin(phone), password });
      if (error || !data.user) return setError(errMsg(error));
      const { data: p, error: e2 } = await sb.from("profiles").select("role").eq("id", data.user.id).single();
      if (e2 || !p) return setError("Connexion interrompue. Vérifiez votre réseau et réessayez.");
      setPassword("");
      router.replace(homeFor(p.role as Role));
    } catch {
      setError("Connexion impossible. Vérifiez votre réseau et réessayez.");
    } finally {
      // Toujours libérer le bouton : cette page reste en mémoire et peut être réaffichée.
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-10">
      <div className="text-center"><Link href="/"><Logo hero /></Link></div>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <h1 className="text-xl font-bold">Connexion</h1>
          <Field label="Numéro de téléphone">
            <Input inputMode="tel" autoComplete="tel" placeholder="07 01 02 03 04" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          </Field>
          <Field label="Mot de passe">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <Alert>{error}</Alert>
          <Button type="submit" busy={busy} className="w-full">Se connecter</Button>
          <p className="text-center text-sm text-neutral-600">
            Mot de passe oublié ? Contactez votre coordinateur LA CENTRALE.
          </p>
        </form>
      </Card>
      <p className="text-center text-sm">
        Pas encore de compte ? <Link className="font-semibold text-brand" href="/inscription/livreur">Livreur</Link> ·{" "}
        <Link className="font-semibold text-brand" href="/inscription/vendeur">Commerçant</Link>
      </p>
    </main>
  );
}

export default function Connexion() {
  return <Suspense><LoginForm /></Suspense>;
}
