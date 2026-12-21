"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Alert, Button, Card, Field, Loading, Page, Pill, Select, Textarea, TopBar } from "@/components/ui";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { homeFor, useProfile } from "@/lib/session";
import type { Ticket } from "@/lib/types";

const CATEGORIES = [
  ["urgence", "Urgence (accident, agression, vol en cours)", "P1"],
  ["paiement", "Paiement ou reversement", "P2"],
  ["colis", "Colis manquant ou endommagé", "P2"],
  ["livraison", "Retard, absence, adresse", "P3"],
  ["compte", "Mon compte", "P4"],
  ["autre", "Autre question", "P4"],
] as const;

function AssistanceForm() {
  const params = useSearchParams();
  const orderId = params.get("commande");
  const { profile } = useProfile(["livreur", "vendeur"]);
  const [cat, setCat] = useState<string>(CATEGORIES[3][0]);
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [support, setSupport] = useState("");

  async function load() {
    const sb = supabase();
    const [{ data }, { data: s }] = await Promise.all([
      sb.from("tickets").select("*").order("created_at", { ascending: false }).limit(20),
      sb.from("settings").select("support_phone").single(),
    ]);
    setTickets((data as Ticket[]) ?? []);
    setSupport(s?.support_phone ?? "");
  }
  useEffect(() => { if (profile) load(); }, [profile]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setOk("");
    if (desc.trim().length < 5) return setError("Décrivez le problème en quelques mots.");
    const c = CATEGORIES.find((x) => x[0] === cat)!;
    setBusy(true);
    const { error } = await supabase().rpc("open_ticket", { p_order: orderId, p_priority: c[2], p_category: c[0], p_description: desc.trim() });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setDesc("");
    setOk("Demande envoyée. Le support vous répond au plus vite.");
    load();
  }

  if (!profile) return <Loading />;
  return (
    <>
      <TopBar back={homeFor(profile.role)} title="Assistance" />
      <Page>
        {support && <Alert tone="info">Urgence : appelez le support au <a className="font-bold underline" href={`tel:${support}`}>{support}</a>.</Alert>}
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Sujet">
              <Select value={cat} onChange={(e) => setCat(e.target.value)}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
            </Field>
            <Field label="Description"><Textarea rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
            {orderId && <p className="text-xs text-neutral-500">Cette demande sera rattachée à la commande.</p>}
            <Alert>{error}</Alert><Alert tone="good">{ok}</Alert>
            <Button type="submit" busy={busy} className="w-full">Envoyer</Button>
          </form>
        </Card>
        <h2 className="text-lg font-bold">Mes demandes</h2>
        {tickets.map((t) => (
          <Card key={t.id} className="space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">{dateTime(t.created_at)}</span>
              <Pill tone={t.status === "resolu" ? "good" : "warn"}>{t.status === "resolu" ? "Résolu" : t.status === "en_cours" ? "En cours" : "Ouvert"}</Pill></div>
            <p>{t.description}</p>
            {t.resolution && <p className="text-brand">Réponse : {t.resolution}</p>}
          </Card>
        ))}
      </Page>
    </>
  );
}

export default function Assistance() {
  return <Suspense><AssistanceForm /></Suspense>;
}
