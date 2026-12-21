"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert, Card, Empty, LinkButton, Loading, Page, TopBar } from "@/components/ui";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { dateTime, fcfa } from "@/lib/labels";
import { supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";
import type { Order, Payment, Vendeur } from "@/lib/types";

const FILTERS = [
  ["actives", "En cours"],
  ["livrees", "Livrées"],
  ["toutes", "Toutes"],
] as const;

export default function VendeurHome() {
  const { profile, signOut } = useProfile(["vendeur"]);
  const [me, setMe] = useState<Vendeur | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("actives");

  const load = useCallback(async () => {
    if (!profile) return;
    const sb = supabase();
    const [{ data: v }, { data: o }, { data: p }] = await Promise.all([
      sb.from("vendeurs").select("*").eq("id", profile.id).single(),
      sb.from("orders").select("*").eq("vendeur_id", profile.id).order("created_at", { ascending: false }).limit(300),
      sb.from("payments").select("*").order("declared_at", { ascending: false }).limit(500),
    ]);
    setMe(v as Vendeur); setOrders((o as Order[]) ?? []); setPayments((p as Payment[]) ?? []);
  }, [profile]);
  useEffect(() => { load(); }, [load]);
  usePolling(load, 30000, !!profile);

  if (!profile || !me || !orders) return <><TopBar /><Loading /></>;
  const active = ["en_attente_client", "confirmee", "affectee", "acceptee", "collectee", "echec"];
  const shown = orders.filter((o) => filter === "toutes" ? true : filter === "actives" ? active.includes(o.status) : ["livree", "cloturee"].includes(o.status));
  const encaisse = payments.reduce((s, p) => s + p.amount, 0);
  const valide = payments.filter((p) => p.status === "valide").reduce((s, p) => s + p.amount, 0);
  const enAttente = payments.filter((p) => p.status === "declare").reduce((s, p) => s + p.amount, 0);

  return (
    <>
      <TopBar right={<button onClick={signOut} className="text-sm text-neutral-600">Déconnexion</button>} />
      <Page>
        <div>
          <p className="text-lg font-bold">{me.business_name}</p>
          <p className="text-sm text-neutral-600">{me.pickup_address} · {me.zone}</p>
        </div>
        {!me.validated ? (
          <Alert tone="info">Votre compte est en cours d&apos;activation par l&apos;équipe LA CENTRALE. Vous pourrez créer des commandes dès sa validation.</Alert>
        ) : (
          <LinkButton href="/vendeur/nouvelle" variant="accent" className="w-full text-lg">+ Nouvelle livraison</LinkButton>
        )}

        <div className="grid grid-cols-3 gap-2 text-center">
          <Card className="p-3"><p className="text-xs text-neutral-500">Encaissé pour vous</p><p className="font-bold">{fcfa(encaisse)}</p></Card>
          <Card className="p-3"><p className="text-xs text-neutral-500">Pas encore reversé</p><p className="font-bold text-accent">{fcfa(enAttente)}</p></Card>
          <Card className="p-3"><p className="text-xs text-neutral-500">Validé</p><p className="font-bold text-brand">{fcfa(valide)}</p></Card>
        </div>

        <div className="flex gap-2" role="tablist">
          {FILTERS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${filter === k ? "bg-brand text-white" : "bg-white text-neutral-700 ring-1 ring-black/10"}`}>{l}</button>
          ))}
        </div>

        {shown.length === 0 ? <Empty>Aucune commande ici.</Empty> : shown.map((o) => (
          <Link key={o.id} href={`/vendeur/commande/${o.id}`} className="block">
            <Card className="space-y-1">
              <div className="flex items-center justify-between gap-2"><span className="font-semibold">{o.recipient_name}</span><OrderStatusPill status={o.status} /></div>
              <p className="text-sm text-neutral-600">{o.ref} · {o.zone} · {dateTime(o.created_at)}</p>
              {o.amount_to_collect > 0 && <p className="text-sm">À encaisser : {fcfa(o.amount_to_collect)}</p>}
            </Card>
          </Link>
        ))}
        <LinkButton href="/assistance" variant="secondary" className="w-full">Assistance</LinkButton>
      </Page>
    </>
  );
}
