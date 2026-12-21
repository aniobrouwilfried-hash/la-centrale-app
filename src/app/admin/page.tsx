"use client";
import { useEffect, useState } from "react";
import { AdminShell, Tabs } from "@/components/AdminShell";
import { Card } from "@/components/ui";
import { supabase } from "@/lib/supabase";

type Kpis = {
  commandes_creees: number; commandes_confirmees: number; commandes_affectees: number; livrees: number; echecs: number;
  retours: number; annulees: number; livreurs_verifies: number; livreurs_disponibles: number; livreurs_en_attente: number;
  vendeurs_valides: number; tickets_ouverts: number; paiements_a_verifier: number; delai_moyen_min: number | null;
};

const PERIODS: [string, string][] = [["1", "Aujourd'hui"], ["7", "7 jours"], ["30", "30 jours"]];

function pct(n: number, d: number) { return d ? `${Math.round((n / d) * 100)} %` : "—"; }

export default function Dashboard() {
  const [period, setPeriod] = useState("7");
  const [k, setK] = useState<Kpis | null>(null);
  useEffect(() => {
    const from = period === "1" ? new Date(new Date().setHours(0, 0, 0, 0)) : new Date(Date.now() - Number(period) * 864e5);
    supabase().rpc("staff_kpis", { p_from: from.toISOString() }).then(({ data }) => setK(((data as Kpis[]) ?? [])[0] ?? null));
  }, [period]);

  const tile = (label: string, value: string | number, sub?: string, tone = "") => (
    <Card key={label}><p className="text-xs text-neutral-500">{label}</p><p className={`text-2xl font-bold ${tone}`}>{value}</p>{sub && <p className="text-xs text-neutral-500">{sub}</p>}</Card>
  );

  return (
    <AdminShell title="Tableau de bord" actions={<Tabs value={period} onChange={setPeriod} options={PERIODS} />}>
      {() => !k ? <p>Chargement…</p> : (
        <>
          <h2 className="font-semibold">Opérations (commandes créées sur la période)</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {tile("Commandes créées", k.commandes_creees)}
            {tile("Confirmées par le client", k.commandes_confirmees, `${pct(k.commandes_confirmees, k.commandes_creees)} des créées`)}
            {tile("Livrées", k.livrees, `${pct(k.livrees, k.commandes_affectees)} des affectées`, "text-brand")}
            {tile("Échecs (au moins un)", k.echecs, `${pct(k.echecs, k.commandes_affectees)} des affectées`, k.echecs ? "text-red-700" : "")}
            {tile("Retours au vendeur", k.retours)}
            {tile("Annulées", k.annulees, `${pct(k.annulees, k.commandes_creees)} des créées`)}
            {tile("Délai collecte → remise", k.delai_moyen_min != null ? `${k.delai_moyen_min} min` : "—", "moyenne des livrées")}
          </div>
          <h2 className="font-semibold">Réseau et suivi (aujourd&apos;hui)</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {tile("Livreurs vérifiés", k.livreurs_verifies)}
            {tile("Livreurs en service", k.livreurs_disponibles, `${pct(k.livreurs_disponibles, k.livreurs_verifies)} des vérifiés`)}
            {tile("Dossiers à vérifier", k.livreurs_en_attente, undefined, k.livreurs_en_attente ? "text-accent" : "")}
            {tile("Commerçants actifs", k.vendeurs_valides)}
            {tile("Tickets ouverts", k.tickets_ouverts, undefined, k.tickets_ouverts ? "text-accent" : "")}
            {tile("Paiements à vérifier", k.paiements_a_verifier, undefined, k.paiements_a_verifier ? "text-accent" : "")}
          </div>
          <p className="text-xs text-neutral-500">Chaque taux indique son dénominateur. Les échecs comptent les commandes ayant connu au moins un échec sur la période.</p>
        </>
      )}
    </AdminShell>
  );
}
