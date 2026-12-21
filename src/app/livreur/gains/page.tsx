"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, Empty, Loading, Page, Pill, TopBar } from "@/components/ui";
import { PAYMENT_STATUS, dateTime, fcfa } from "@/lib/labels";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";
import type { Order, Payment } from "@/lib/types";

export default function Gains() {
  const { profile } = useProfile(["livreur"]);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  useEffect(() => {
    if (!profile) return;
    const sb = supabase();
    sb.from("orders").select("*").eq("livreur_id", profile.id).in("status", ["livree", "cloturee"]).order("delivered_at", { ascending: false }).limit(200)
      .then(({ data }) => setOrders((data as Order[]) ?? []));
    sb.from("payments").select("*").eq("livreur_id", profile.id).order("declared_at", { ascending: false }).limit(200)
      .then(({ data }) => setPayments((data as Payment[]) ?? []));
  }, [profile]);

  if (!orders) return <><TopBar back="/livreur" title="Mes gains" /><Loading /></>;
  const since = (d: number) => orders.filter((o) => o.delivered_at && Date.now() - new Date(o.delivered_at).getTime() < d * 864e5);
  const sum = (l: Order[]) => l.reduce((s, o) => s + o.livreur_amount, 0);
  const aReverser = payments.filter((p) => p.status === "declare").reduce((s, p) => s + p.amount, 0);

  return (
    <>
      <TopBar back="/livreur" title="Mes gains" />
      <Page>
        <div className="grid grid-cols-2 gap-3">
          <Card><p className="text-xs text-neutral-500">7 derniers jours</p><p className="text-xl font-bold">{fcfa(sum(since(7)))}</p><p className="text-xs text-neutral-500">{since(7).length} livraison{since(7).length > 1 ? "s" : ""}</p></Card>
          <Card><p className="text-xs text-neutral-500">Encaissé à reverser</p><p className="text-xl font-bold text-accent">{fcfa(aReverser)}</p><p className="text-xs text-neutral-500">aux commerçants</p></Card>
        </div>
        <h2 className="text-lg font-bold">Livraisons</h2>
        {orders.length === 0 ? <Empty>Aucune livraison pour le moment.</Empty> : orders.map((o) => {
          const p = payments.filter((x) => x.order_id === o.id);
          return (
            <Link key={o.id} href={`/livreur/mission/${o.id}`} className="block">
              <Card className="flex items-center justify-between gap-2 text-sm">
                <div><p className="font-semibold">{o.ref}</p><p className="text-neutral-500">{dateTime(o.delivered_at)}</p></div>
                <div className="text-right"><p className="font-semibold">{fcfa(o.livreur_amount)}</p>
                  {p.length > 0 && <Pill tone={PAYMENT_STATUS[p[p.length - 1].status].tone}>{PAYMENT_STATUS[p[p.length - 1].status].label}</Pill>}
                </div>
              </Card>
            </Link>
          );
        })}
      </Page>
    </>
  );
}
