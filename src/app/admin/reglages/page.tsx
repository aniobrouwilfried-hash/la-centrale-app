"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Td } from "@/components/AdminShell";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui";
import { DISPATCH_MODES } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import type { Zone } from "@/lib/zones";

export default function Reglages() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [s, setS] = useState({ commission_pct: "15", support_phone: "" });
  const [d, setD] = useState({ dispatch_mode: "semi", offer_timeout_min: "5" });
  const [newZone, setNewZone] = useState({ name: "", base_fee: "1500" });
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: z }, { data: st }] = await Promise.all([sb.from("zones").select("*").order("name"), sb.from("settings").select("*").single()]);
    setZones((z as Zone[]) ?? []);
    if (st) {
      setS({ commission_pct: String(st.commission_pct), support_phone: st.support_phone });
      setD({ dispatch_mode: st.dispatch_mode ?? "semi", offer_timeout_min: String(st.offer_timeout_min ?? 5) });
    }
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
          <h2 className="font-semibold">Affectation des commandes</h2>
          <Card className="grid gap-3 md:grid-cols-3 md:items-end">
            <Field label="Mode d'affectation" hint={DISPATCH_MODES[d.dispatch_mode]?.hint}>
              <Select value={d.dispatch_mode} onChange={(e) => setD({ ...d, dispatch_mode: e.target.value })}>
                {Object.entries(DISPATCH_MODES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="Délai de réponse du livreur (minutes)" hint="Passé ce délai, la mission est proposée au livreur suivant (modes semi et automatique).">
              <Input inputMode="numeric" value={d.offer_timeout_min} onChange={(e) => setD({ ...d, offer_timeout_min: e.target.value })} />
            </Field>
            <Button onClick={() => {
              const t = Math.round(Number(d.offer_timeout_min));
              if (!(t >= 1 && t <= 60)) return setError("Le délai doit être compris entre 1 et 60 minutes.");
              wrap(supabase().from("settings").update({ dispatch_mode: d.dispatch_mode, offer_timeout_min: t, updated_at: new Date().toISOString() }).eq("id", 1), "Mode d'affectation enregistré.");
            }}>Enregistrer</Button>
          </Card>
          <p className="text-xs text-neutral-500">Critères de classement : zone de livraison (+50), zone de collecte (+30), missions en cours (−15 chacune), fiabilité sur 30 jours (jusqu&apos;à +20), modules de formation validés (+2 chacun, max +10), équité : temps depuis la dernière mission (jusqu&apos;à +10). Seuls les livreurs vérifiés, en service et sous leur capacité sont proposés ; un livreur qui a refusé une commande ne la revoit pas.</p>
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
