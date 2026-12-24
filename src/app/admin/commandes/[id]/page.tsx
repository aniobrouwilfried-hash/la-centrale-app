"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import { Alert, Button, Card, Field, Input, LinkButton, Pill, Select } from "@/components/ui";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { Timeline, type OrderEvent } from "@/components/Timeline";
import { ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS, fcfa, type OrderStatus } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { telLink, whatsappLink } from "@/lib/phone";
import { loadDispatchable, rankFor, type LivreurRow } from "@/lib/admin";
import type { Order, Payment } from "@/lib/types";

type Suggestion = { livreur_id: string; badge_code: string; full_name: string; zone: string; load: number; score: number; reasons: string };
type Full = Order & {
  vendeurs: { business_name: string; pickup_address: string; pickup_landmark: string } | null;
  livreurs: { badge_code: string } | null;
};

export default function CommandeAdmin() {
  const { id } = useParams<{ id: string }>();
  const [o, setO] = useState<Full | null>(null);
  const [secrets, setSecrets] = useState<{ pickup_code: string; client_token: string } | null>(null);
  const [vPhone, setVPhone] = useState("");
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [livreurs, setLivreurs] = useState<(LivreurRow & { load: number })[]>([]);
  const [pick, setPick] = useState("");
  const [sugg, setSugg] = useState<Suggestion[]>([]);
  const [note, setNote] = useState("");
  const [forced, setForced] = useState<OrderStatus>("annulee");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const sb = supabase();
    const { data } = await sb.from("orders").select("*, vendeurs(business_name, pickup_address, pickup_landmark), livreurs(badge_code)").eq("id", id).single();
    const order = data as Full | null;
    setO(order);
    if (!order) return;
    const [{ data: s }, { data: ev }, { data: p }, { data: vp }, l] = await Promise.all([
      sb.rpc("vendeur_order_secrets", { p_order: id }),
      sb.from("order_events").select("*, profiles(full_name)").eq("order_id", id).order("id"),
      sb.from("payments").select("*").eq("order_id", id).order("declared_at"),
      sb.from("profiles").select("phone").eq("id", order.vendeur_id).single(),
      loadDispatchable(),
    ]);
    if (order.status === "confirmee" || order.status === "affectee") {
      const { data: sg } = await sb.rpc("dispatch_suggestions", { p_order: id });
      setSugg((sg as Suggestion[]) ?? []);
    } else setSugg([]);
    setSecrets(((s as { pickup_code: string; client_token: string }[]) ?? [])[0] ?? null);
    setEvents((ev as OrderEvent[]) ?? []);
    setPayments((p as Payment[]) ?? []);
    setVPhone(vp?.phone ?? "");
    setLivreurs(l);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function run(fn: string, args: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setOk("");
    const { error } = await supabase().rpc(fn, args);
    setBusy(false);
    if (error) return setError(errMsg(error));
    setOk(success); setNote(""); load();
  }

  return (
    <AdminShell title={o ? `Commande ${o.ref}` : "Commande"} actions={o && <OrderStatusPill status={o.status} />}>
      {(me) => !o ? <p>Chargement…</p> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Alert tone="good">{ok}</Alert><Alert>{error}</Alert>
            <Card className="space-y-1 text-sm">
              <p className="font-semibold">Collecte : {o.vendeurs?.business_name}</p>
              <p>{o.vendeurs?.pickup_address} {o.vendeurs?.pickup_landmark && `— ${o.vendeurs.pickup_landmark}`}</p>
              {vPhone && <p><a className="text-brand underline" href={telLink(vPhone)}>{vPhone}</a></p>}
              <p className="pt-2 font-semibold">Livraison : {o.recipient_name} · <a className="text-brand underline" href={telLink(o.recipient_phone)}>{o.recipient_phone}</a></p>
              <p>{o.address} {o.landmark && `— ${o.landmark}`} ({o.zone}) {o.lat ? `· GPS ${o.lat.toFixed(5)}, ${o.lng?.toFixed(5)}` : "· pas de GPS"}</p>
              <p>Créneau : {o.slot || "—"} · Consignes : {o.instructions || "—"}</p>
              <p>Colis : {o.content} · valeur {fcfa(o.declared_value)}</p>
              <p>Frais {fcfa(o.delivery_fee)} = livreur {fcfa(o.livreur_amount)} + plateforme {fcfa(o.platform_amount)}</p>
              <p>{o.payment_mode === "prepaye" ? "Prépayée" : `À encaisser : ${fcfa(o.amount_to_collect)}`}</p>
              <p>Livreur : {o.livreurs?.badge_code ?? "—"}</p>
            </Card>
            {secrets && (
              <Card className="space-y-2 text-sm">
                <p>Code de collecte : <b className="font-mono">{secrets.pickup_code}</b></p>
                <div className="flex gap-2">
                  <LinkButton external variant="secondary" className="flex-1 text-sm"
                    href={whatsappLink(o.recipient_phone, `Bonjour ${o.recipient_name}, merci de confirmer votre livraison LA CENTRALE (${o.ref}) ici : ${window.location.origin}/c/${secrets.client_token}`)}>Relancer le client (WhatsApp)</LinkButton>
                  <LinkButton external variant="secondary" className="flex-1 text-sm" href={`/c/${secrets.client_token}`}>Page client</LinkButton>
                </div>
              </Card>
            )}

            {["confirmee", "affectee", "acceptee"].includes(o.status) && (
              <Card className="space-y-3">
                {o.status === "confirmee" && (
                  <div className="space-y-2">
                    <p className="font-semibold">Livreurs proposés</p>
                    {sugg.length === 0 ? <p className="text-sm text-neutral-500">Aucun livreur vérifié, en service et disponible pour le moment.</p> : sugg.map((g, i) => (
                      <div key={g.livreur_id} className="flex items-center justify-between gap-3 rounded-lg border border-black/5 p-2">
                        <div className="text-sm">
                          <p className="font-medium">{i === 0 ? "★ " : ""}{g.full_name} · {g.badge_code} <span className="text-neutral-500">· score {g.score}</span></p>
                          <p className="text-xs text-neutral-500">{g.reasons}</p>
                        </div>
                        <Button variant={i === 0 ? "primary" : "secondary"} className="min-h-0 py-1.5 text-sm" busy={busy}
                          onClick={() => run("staff_assign", { p_order: o.id, p_livreur: g.livreur_id }, `Mission proposée à ${g.badge_code}.`)}>Affecter</Button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="font-semibold">{o.livreur_id ? "Réaffecter" : "Choisir un autre livreur"}</p>
                <Select value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Choisir un livreur…</option>
                  {rankFor(o.zone, livreurs).map((l) => <option key={l.id} value={l.id}>{l.available ? "●" : "○"} {l.profiles?.full_name} · {l.badge_code} · {l.zone} · {l.load} en cours</option>)}
                </Select>
                <Button disabled={!pick} busy={busy} onClick={() => run("staff_assign", { p_order: o.id, p_livreur: pick }, "Mission proposée au livreur.")}>Valider</Button>
              </Card>
            )}

            {o.status === "echec" && (
              <Card className="space-y-3">
                <p className="font-semibold">Après l&apos;échec</p>
                <Field label="Note (nouveau créneau, accord du client…)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <Button busy={busy} onClick={() => run("staff_reschedule", { p_order: o.id, p_note: note }, "Nouvelle présentation planifiée.")}>Replanifier une présentation</Button>
                <p className="text-xs text-neutral-500">Pour un retour au commerçant, le livreur le valide avec le code de collecte.</p>
              </Card>
            )}

            {["en_attente_client", "confirmee", "affectee", "acceptee"].includes(o.status) && (
              <Card className="space-y-3">
                <Field label="Motif d'annulation"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <Button variant="danger" busy={busy} onClick={() => run("vendeur_cancel", { p_order: o.id, p_reason: note }, "Commande annulée.")}>Annuler la commande</Button>
              </Card>
            )}

            {me.role === "admin" && (
              <Card className="space-y-3">
                <p className="font-semibold">Forcer un statut (administrateur)</p>
                <p className="text-xs text-neutral-500">À réserver aux corrections. Le motif est journalisé.</p>
                <Select value={forced} onChange={(e) => setForced(e.target.value as OrderStatus)}>
                  {Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </Select>
                <Field label="Motif"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <Button variant="danger" busy={busy} onClick={() => run("staff_set_status", { p_order: o.id, p_status: forced, p_note: note }, "Statut modifié.")}>Appliquer</Button>
              </Card>
            )}
          </div>
          <div className="space-y-4">
            {payments.length > 0 && (
              <Card className="space-y-2">
                <p className="font-semibold">Paiements</p>
                {payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-sm">
                    <span>{fcfa(p.amount)} · {PAYMENT_METHODS[p.method]} {p.reference && `· réf. ${p.reference}`} {p.remit_reference && `· reversé ${p.remit_reference}`}</span>
                    <Pill tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Pill>
                  </div>
                ))}
              </Card>
            )}
            <Card><p className="mb-3 font-semibold">Historique</p><Timeline events={events} /></Card>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
