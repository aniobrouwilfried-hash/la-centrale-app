"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Td } from "@/components/AdminShell";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { errMsg, supabase } from "@/lib/supabase";
import type { Zone } from "@/lib/zones";

export default function Reglages() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [s, setS] = useState({ commission_pct: "15", support_phone: "" });
  const [newZone, setNewZone] = useState({ name: "", base_fee: "1500" });
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: z }, { data: st }] = await Promise.all([sb.from("zones").select("*").order("name"), sb.from("settings").select("*").single()]);
    setZones((z as Zone[]) ?? []);
    if (st) setS({ commission_pct: String(st.commission_pct), support_phone: st.support_phone });
  }, []);
  useEffect(() => { load(); }, [load]);

  async function wrap(p: PromiseLike<{ error: unknown }>, msg: string) {
    setError(""); setOk("");
    const { error } = await p;
    if (error) return setError(errMsg(error));
    setOk(msg); load();
  }

  return (
    <AdminShell title="Réglages">
      {() => (
        <>
          <Alert>{error}</Alert><Alert tone="good">{ok}</Alert>
          <Card className="grid gap-3 md:grid-cols-3 md:items-end">
            <Field label="Part plateforme sur les frais (%)" hint="S'applique aux nouvelles commandes."><Input inputMode="decimal" value={s.commission_pct} onChange={(e) => setS({ ...s, commission_pct: e.target.value })} /></Field>
            <Field label="Téléphone du support" hint="Affiché aux clients et livreurs."><Input value={s.support_phone} onChange={(e) => setS({ ...s, support_phone: e.target.value })} /></Field>
            <Button onClick={() => wrap(supabase().from("settings").update({ commission_pct: Number(s.commission_pct), support_phone: s.support_phone, updated_at: new Date().toISOString() }).eq("id", 1), "Réglages enregistrés.")}>Enregistrer</Button>
          </Card>
          <h2 className="font-semibold">Zones desservies et frais de livraison</h2>
          <Table head={["Zone", "Frais (FCFA)", "Active", ""]}>
            {zones.map((z) => (
              <tr key={z.id}>
                <Td>{z.name}</Td>
                <Td><Input className="w-32 py-1.5" defaultValue={z.base_fee} onBlur={(e) => Number(e.target.value) !== z.base_fee && wrap(supabase().from("zones").update({ base_fee: Number(e.target.value) }).eq("id", z.id), `Frais de ${z.name} mis à jour.`)} /></Td>
                <Td>{z.active ? "Oui" : "Non"}</Td>
                <Td><Button variant="secondary" className="min-h-0 py-1.5 text-sm" onClick={() => wrap(supabase().from("zones").update({ active: !z.active }).eq("id", z.id), "Zone mise à jour.")}>{z.active ? "Fermer" : "Ouvrir"}</Button></Td>
              </tr>
            ))}
          </Table>
          <Card className="grid gap-3 md:grid-cols-3 md:items-end">
            <Field label="Nouvelle zone"><Input value={newZone.name} onChange={(e) => setNewZone({ ...newZone, name: e.target.value })} /></Field>
            <Field label="Frais (FCFA)"><Input value={newZone.base_fee} onChange={(e) => setNewZone({ ...newZone, base_fee: e.target.value })} /></Field>
            <Button onClick={() => newZone.name.trim() && wrap(supabase().from("zones").insert({ name: newZone.name.trim(), base_fee: Number(newZone.base_fee) }), "Zone ajoutée.")}>Ajouter</Button>
          </Card>
        </>
      )}
    </AdminShell>
  );
}
