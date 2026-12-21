"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Page, Select, Textarea, TopBar } from "@/components/ui";
import { SLOTS, fcfa } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { useProfile } from "@/lib/session";
import { useZones } from "@/lib/zones";

export default function NouvelleCommande() {
  const router = useRouter();
  useProfile(["vendeur"]);
  const zones = useZones();
  const [f, setF] = useState({
    recipient_name: "", recipient_phone: "", zone: "", address: "", landmark: "", content: "", declared_value: "",
    payment_mode: "a_la_livraison", fee_payer: "client", slot: "", instructions: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const fee = zones.find((z) => z.name === f.zone)?.base_fee ?? 0;
  const value = Number(f.declared_value || 0);
  const toCollect = f.payment_mode === "prepaye" ? 0 : value + (f.fee_payer === "client" ? fee : 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isValidPhone(f.recipient_phone)) return setError("Numéro du client invalide (10 chiffres).");
    if (!f.zone) return setError("Choisissez la zone de livraison.");
    setBusy(true);
    const { data, error } = await supabase().rpc("vendeur_create_order", {
      p_recipient_name: f.recipient_name, p_recipient_phone: normalizePhone(f.recipient_phone), p_address: f.address, p_landmark: f.landmark,
      p_zone: f.zone, p_content: f.content, p_declared_value: value, p_payment_mode: f.payment_mode,
      p_amount_to_collect: toCollect, p_slot: f.slot, p_instructions: f.instructions,
    });
    setBusy(false);
    if (error) return setError(errMsg(error));
    router.replace(`/vendeur/commande/${data}?nouvelle=1`);
  }

  return (
    <>
      <TopBar back="/vendeur" title="Nouvelle livraison" />
      <Page>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Nom du client"><Input value={f.recipient_name} onChange={set("recipient_name")} required /></Field>
            <Field label="Téléphone du client"><Input inputMode="tel" value={f.recipient_phone} onChange={set("recipient_phone")} required placeholder="07 01 02 03 04" /></Field>
            <Field label="Zone de livraison">
              <Select value={f.zone} onChange={set("zone")} required>
                <option value="">Choisir…</option>
                {zones.map((z) => <option key={z.id} value={z.name}>{z.name} — {fcfa(z.base_fee)}</option>)}
              </Select>
            </Field>
            <Field label="Adresse (si connue)" hint="Le client pourra la compléter et placer son repère sur la carte.">
              <Input value={f.address} onChange={set("address")} placeholder="Riviera Palmeraie, rue…" />
            </Field>
            <Field label="Repère"><Input value={f.landmark} onChange={set("landmark")} placeholder="Près de la pharmacie…" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Contenu du colis"><Input value={f.content} onChange={set("content")} required placeholder="Robe, chaussures…" /></Field>
              <Field label="Valeur (FCFA)"><Input inputMode="numeric" value={f.declared_value} onChange={(e) => setF({ ...f, declared_value: e.target.value.replace(/\D/g, "") })} required /></Field>
            </div>
            <Field label="Paiement de l'article">
              <Select value={f.payment_mode} onChange={set("payment_mode")}>
                <option value="a_la_livraison">Le client paie à la livraison</option>
                <option value="prepaye">Déjà payé</option>
              </Select>
            </Field>
            {f.payment_mode === "a_la_livraison" && (
              <Field label="Frais de livraison payés par">
                <Select value={f.fee_payer} onChange={set("fee_payer")}>
                  <option value="client">Le client (ajoutés au montant à encaisser)</option>
                  <option value="vendeur">Moi, le commerçant</option>
                </Select>
              </Field>
            )}
            <Field label="Créneau souhaité">
              <Select value={f.slot} onChange={set("slot")}>
                <option value="">Le client choisira</option>
                {SLOTS.map((s) => <option key={s}>{s}</option>)}
              </Select>
            </Field>
            <Field label="Consignes"><Textarea rows={2} value={f.instructions} onChange={set("instructions")} placeholder="Fragile, appeler avant…" /></Field>

            <div className="rounded-xl bg-brand-light p-3 text-sm">
              <div className="flex justify-between"><span>Frais de livraison</span><b>{fee ? fcfa(fee) : "—"}</b></div>
              <div className="flex justify-between"><span>Montant que le livreur encaisse</span><b>{fcfa(toCollect)}</b></div>
              <p className="mt-1 text-xs text-neutral-600">Les frais sont affichés avant validation. Ils rémunèrent le livreur et LA CENTRALE.</p>
            </div>
            <Alert>{error}</Alert>
            <Button type="submit" busy={busy} className="w-full">Créer la commande</Button>
          </form>
        </Card>
      </Page>
    </>
  );
}
