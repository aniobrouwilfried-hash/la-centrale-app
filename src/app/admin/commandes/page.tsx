"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Tabs, Td } from "@/components/AdminShell";
import { Alert, Button, Select } from "@/components/ui";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { dateTime, fcfa } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { loadDispatchable, rankFor, type LivreurRow } from "@/lib/admin";
import { usePolling } from "@/lib/session";
import type { Order } from "@/lib/types";

type Row = Order & { vendeurs: { business_name: string } | null; livreurs: { badge_code: string } | null };
type F = "a_affecter" | "en_cours" | "echec" | "attente_client" | "terminees" | "toutes";
const FILTERS: [F, string][] = [["a_affecter", "À affecter"], ["en_cours", "En cours"], ["echec", "Échecs"], ["attente_client", "Attente client"], ["terminees", "Terminées"], ["toutes", "Toutes"]];
const STATUSES: Record<F, string[] | null> = {
  a_affecter: ["confirmee"], en_cours: ["affectee", "acceptee", "collectee"], echec: ["echec"],
  attente_client: ["en_attente_client"], terminees: ["livree", "retournee", "annulee", "cloturee"], toutes: null,
};

export default function Commandes() {
  const [filter, setFilter] = useState<F>("a_affecter");
  const [rows, setRows] = useState<Row[]>([]);
  const [livreurs, setLivreurs] = useState<(LivreurRow & { load: number })[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [info, setInfo] = useState("");

  const load = useCallback(async () => {
    let q = supabase().from("orders").select("*, vendeurs(business_name), livreurs(badge_code)").order("created_at", { ascending: false }).limit(300);
    const st = STATUSES[filter];
    if (st) q = q.in("status", st);
    const [{ data }, l] = await Promise.all([q, loadDispatchable()]);
    setRows((data as Row[]) ?? []);
    setLivreurs(l);
  }, [filter]);
  useEffect(() => { load(); }, [load]);
  usePolling(load, 20000);

  async function assignBest(id: string) {
    setBusy(id); setError(""); setInfo("");
    const { data, error } = await supabase().rpc("staff_assign_best", { p_order: id });
    setBusy("");
    if (error) return setError(errMsg(error));
    setInfo(`Mission proposée à ${data}.`); load();
  }

  async function assignAllBest() {
    setBusy("all"); setError(""); setInfo("");
    let n = 0; const fails: string[] = [];
    for (const o of rows.filter((r) => r.status === "confirmee")) {
      const { error } = await supabase().rpc("staff_assign_best", { p_order: o.id });
      if (error) fails.push(o.ref); else n++;
    }
    setBusy("");
    setInfo(`${n} commande${n > 1 ? "s" : ""} proposée${n > 1 ? "s" : ""} au meilleur livreur.`);
    if (fails.length) setError(`Sans livreur disponible : ${fails.join(", ")}`);
    load();
  }

  async function assign(id: string) {
    if (!pick[id]) return;
    setBusy(id); setError("");
    const { error } = await supabase().rpc("staff_assign", { p_order: id, p_livreur: pick[id] });
    setBusy("");
    if (error) return setError(errMsg(error));
    load();
  }

  return (
    <AdminShell title="Commandes" actions={<Tabs value={filter} onChange={setFilter} options={FILTERS} />}>
      {() => (
        <>
          <Alert>{error}</Alert><Alert tone="good">{info}</Alert>
          {filter === "a_affecter" && rows.length > 0 && (
            <div className="flex items-center gap-3">
              <Button busy={busy === "all"} onClick={assignAllBest}>Affecter tout aux meilleurs livreurs</Button>
              <span className="text-xs text-neutral-500">Chaque commande part au livreur le mieux classé (zone, charge, fiabilité, formation, équité).</span>
            </div>
          )}
          <Table head={["Commande", "Commerçant", "Destination", "Créneau", "À encaisser", "Statut", filter === "a_affecter" ? "Affecter à" : "Livreur"]}>
            {rows.map((o) => (
              <tr key={o.id}>
                <Td><Link className="font-semibold text-brand" href={`/admin/commandes/${o.id}`}>{o.ref}</Link><div className="text-xs text-neutral-500">{dateTime(o.created_at)}</div></Td>
                <Td>{o.vendeurs?.business_name}</Td>
                <Td>{o.zone}<div className="text-xs text-neutral-500">{o.address}</div></Td>
                <Td>{o.slot}</Td>
                <Td>{fcfa(o.amount_to_collect)}</Td>
                <Td><OrderStatusPill status={o.status} />{o.attempts > 0 && <div className="text-xs text-red-700">{o.attempts} échec(s)</div>}</Td>
                <Td>
                  {o.status === "confirmee" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="accent" className="min-h-0 py-2" busy={busy === o.id} onClick={() => assignBest(o.id)}>Meilleur livreur</Button>
                      <Select value={pick[o.id] ?? ""} onChange={(e) => setPick({ ...pick, [o.id]: e.target.value })} className="min-w-48 py-2">
                        <option value="">ou choisir…</option>
                        {rankFor(o.zone, livreurs).map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.available ? "●" : "○"} {l.profiles?.full_name} · {l.zone} · {l.load} en cours
                          </option>
                        ))}
                      </Select>
                      <Button className="min-h-0 py-2" busy={busy === o.id} onClick={() => assign(o.id)}>OK</Button>
                    </div>
                  ) : o.livreurs?.badge_code ?? "—"}
                </Td>
              </tr>
            ))}
          </Table>
          {rows.length === 0 && <p className="text-sm text-neutral-500">Aucune commande dans cette vue.</p>}
          <p className="text-xs text-neutral-500">● en service · ○ hors service. Les livreurs sont proposés par disponibilité, zone puis charge.</p>
        </>
      )}
    </AdminShell>
  );
}
