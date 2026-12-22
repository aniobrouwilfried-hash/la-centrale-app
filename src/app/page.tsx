"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, Input, LinkButton, Logo, Button } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { homeFor, type Role } from "@/lib/session";

export default function Home() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [connected, setConnected] = useState<Role | null>(null);

  useEffect(() => {
    (async () => {
      const sb = supabase();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return;
      const { data } = await sb.from("profiles").select("role").eq("id", session.user.id).single();
      if (data) setConnected(data.role as Role);
    })();
  }, []);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-10">
      <div className="text-center">
        <Logo hero />
        <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-neutral-500">Pilote Abidjan</p>
      </div>

      {connected ? (
        <LinkButton href={homeFor(connected)}>Ouvrir mon espace</LinkButton>
      ) : (
        <div className="grid gap-3">
          <LinkButton href="/connexion">Se connecter</LinkButton>
          <LinkButton href="/inscription/livreur" variant="secondary">Je suis livreur : m&apos;inscrire</LinkButton>
          <LinkButton href="/inscription/vendeur" variant="secondary">Je suis commerçant : m&apos;inscrire</LinkButton>
        </div>
      )}

      <Card>
        <form
          onSubmit={(e) => { e.preventDefault(); if (code.trim()) router.push(`/badge/${encodeURIComponent(code.trim().toUpperCase())}`); }}
          className="space-y-3"
        >
          <p className="font-semibold">Vérifier un livreur</p>
          <p className="text-sm text-neutral-600">Scannez son badge QR ou saisissez son numéro de badge.</p>
          <Input placeholder="LC-001234" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Numéro de badge" />
          <Button type="submit" variant="accent" className="w-full">Vérifier</Button>
        </form>
      </Card>
    </main>
  );
}
