"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Tabs, Td } from "@/components/AdminShell";
import { Alert, Button, Card, Input, Pill } from "@/components/ui";
import { ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS, dateTime, fcfa, type OrderStatus } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import type { Order, Payment } from "@/lib/types";

type PRow = Payment & { orders: { ref: string; amount_to_collect: number; vendeurs: { business_name: string } | null } | null; livreurs: { badge_code: string } | null };
type ORow = Order & { vendeurs: { business_name: string } | null };

export default function Finance() {
  const [tab, setTab] = useState<"a_verifier" | "a_cloturer" | "historique">("a_verifier");
  const [pays, setPays] = useState<PRow[]>([]);
  const [toClose, setToClose] = useState<ORow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    let q = sb.from("payments").select("*, orders(ref, amount_to_collect, vendeurs(business_name)), livreurs(badge_code)").order("declared_at", { ascending: false }).limit(500);
    if (tab === "a_verifier") q = q.in("status", ["declare", "reverse", "ecart"]);
    const [{ data: p }, { data: o }] = await Promise.all([
      q,
      sb.from("orders").select("*, vendeurs(business_name)").in("status", ["livree", "retournee", "annulee"]).order("updated_at").limit(500),
    ]);
    setPays((p as PRow[]) ?? []);
    setToClose((o as ORow[]) ?? []);
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  async function check(id: string, status: "valide" | "ecart") {
    setError(""); setOk("");
    if (status === "ecart" && !notes[id]?.trim()) return setError("Décrivez l'écart constaté.");
    const { error } = await supabase().rpc("finance_check_payment", { p_payment: id, p_status: status, p_note: notes[id] ?? "" });
    if (error) return setError(errMsg(error));
    load();
  }
  async function close(id: string) {
    setError(""); setOk("");
    const { error } = await supabase().rpc("finance_close_order", { p_order: id });
    if (error) return setError(errMsg(error));
    setOk("Commande clôturée."); load();
  }

  const totals = pays.reduce((acc, p) => { acc[p.status] = (acc[p.status] ?? 0) + p.amount; return acc; }, {} as Record<string, number>);

  return (
    <AdminShell title="Finance" actions={<Tabs value={tab} onChange={setTab} options={[["a_verifier", "À vérifier"], ["a_cloturer", "À clôturer"], ["historique", "Historique"]]} />}>
      {() => (
        <>
          <Alert>{error}</Alert><Alert tone="good">{ok}</Alert>
          {tab !== "a_cloturer" ? (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {Object.entries(PAYMENT_STATUS).filter(([k]) => tab === "historique" || k !== "valide").map(([k, v]) => (
                  <Card key={k}><p className="text-xs text-neutral-500">{v.label}</p><p className="text-xl font-bold">{fcfa(totals[k] ?? 0)}</p></Card>
                ))}
              </div>
              <Table head={["Commande", "Commerçant", "Livreur", "Encaissé", "Moyen / réf.", "Reversement", "Statut", "Contrôle"]}>
                {pays.map((p) => (
                  <tr key={p.id}>
                    <Td><Link className="text-brand underline" href={`/admin/commandes/${p.order_id}`}>{p.orders?.ref}</Link><div className="text-xs text-neutral-500">{dateTime(p.declared_at)}</div></Td>
                    <Td>{p.orders?.vendeurs?.business_name}</Td>
                    <Td className="font-mono">{p.livreurs?.badge_code}</Td>
                    <Td>{fcfa(p.amount)}{p.orders && p.amount !== p.orders.amount_to_collect && <div className="text-xs text-red-700">attendu {fcfa(p.orders.amount_to_collect)}</div>}</Td>
                    <Td>{PAYMENT_METHODS[p.method]}<div className="text-xs">{p.reference}</div></Td>
                    <Td>{p.remit_reference || "—"}<div className="text-xs text-neutral-500">{dateTime(p.remitted_at)}</div></Td>
                    <Td><Pill tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Pill>{p.note && <div className="text-xs">{p.note}</div>}</Td>
                    <Td>{p.status !== "valide" && (
                      <div className="flex min-w-56 flex-col gap-1">
                        <Input className="py-1.5" placeholder="Note" value={notes[p.id] ?? ""} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} />
                        <div className="flex gap-1">
                          <Button className="min-h-0 flex-1 py-1.5 text-sm" onClick={() => check(p.id, "valide")}>Valider</Button>
                          <Button variant="danger" className="min-h-0 flex-1 py-1.5 text-sm" onClick={() => check(p.id, "ecart")}>Écart</Button>
                        </div>
                      </div>
                    )}</Td>
                  </tr>
                ))}
              </Table>
              <p className="text-xs text-neutral-500">Valider = le commerçant confirme avoir reçu le reversement (référence vérifiée). Une capture d&apos;écran seule ne suffit pas.</p>
            </>
          ) : (
            <Table head={["Commande", "Commerçant", "Statut", "À encaisser", "Frais (livreur / plateforme)", ""]}>
              {toClose.map((o) => (
                <tr key={o.id}>
                  <Td><Link className="text-brand underline" href={`/admin/commandes/${o.id}`}>{o.ref}</Link></Td>
                  <Td>{o.vendeurs?.business_name}</Td>
                  <Td>{ORDER_STATUS[o.status as OrderStatus]?.label ?? o.status}</Td>
                  <Td>{fcfa(o.amount_to_collect)}</Td>
                  <Td>{fcfa(o.livreur_amount)} / {fcfa(o.platform_amount)}</Td>
                  <Td><Button className="min-h-0 py-1.5 text-sm" onClick={() => close(o.id)}>Clôturer</Button></Td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
    </AdminShell>
  );
}
