"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input, Loading, Page, Pill, Select, Textarea, TopBar, LinkButton } from "@/components/ui";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { Timeline, type OrderEvent } from "@/components/Timeline";
import { FAIL_REASONS, PAYMENT_METHODS, PAYMENT_STATUS, fcfa } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { telLink, whatsappLink } from "@/lib/phone";
import { useProfile } from "@/lib/session";
import type { Order, Payment, Vendeur } from "@/lib/types";

export default function Mission() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile(["livreur"]);
  const [o, setO] = useState<Order | null>(null);
  const [vendeur, setVendeur] = useState<(Vendeur & { phone?: string }) | null>(null);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [code, setCode] = useState("");
  const [reason, setReason] = useState(FAIL_REASONS[0]);
  const [note, setNote] = useState("");
  const [pay, setPay] = useState({ method: "especes", amount: "", reference: "" });
  const [remitRef, setRemitRef] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<"" | "fail" | "refuse" | "retour">("");
  const [timeout, setTimeoutMin] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const { data } = await sb.from("orders").select("*").eq("id", id).single();
    const order = data as Order | null;
    setO(order);
    if (!order) return;
    const [{ data: v }, { data: p }, { data: ev }, { data: pays }, { data: st }] = await Promise.all([
      sb.from("vendeurs").select("*").eq("id", order.vendeur_id).single(),
      sb.from("profiles").select("phone").eq("id", order.vendeur_id).single(),
      sb.from("order_events").select("*").eq("order_id", id).order("id"),
      sb.from("payments").select("*").eq("order_id", id).order("declared_at"),
      sb.from("settings").select("dispatch_mode, offer_timeout_min").single(),
    ]);
    setTimeoutMin(st && st.dispatch_mode !== "manuel" ? st.offer_timeout_min : 0);
    setVendeur(v ? { ...(v as Vendeur), phone: p?.phone } : null);
    setEvents((ev as OrderEvent[]) ?? []);
    setPayments((pays as Payment[]) ?? []);
    setPay((s) => ({ ...s, amount: s.amount || String(order.amount_to_collect || "") }));
  }, [id]);

  useEffect(() => { if (profile) load(); }, [profile, load]);

  async function run(fn: string, args: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setOk("");
    const { error } = await supabase().rpc(fn, args);
    setBusy(false);
    if (error) return setError(errMsg(error));
    setCode(""); setNote(""); setMode("");
    setOk(success);
    load();
  }

  if (!o) return <><TopBar back="/livreur" title="Mission" /><Loading /></>;

  const mapsUrl = o.lat && o.lng
    ? `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address} ${o.landmark} ${o.zone} Abidjan`)}`;
  const collected = payments.reduce((s, p) => s + p.amount, 0);
  const mustDeclare = o.status === "livree" && o.amount_to_collect > 0 && collected < o.amount_to_collect;

  return (
    <>
      <TopBar back="/livreur" title={o.ref} right={<OrderStatusPill status={o.status} />} />
      <Page>
        <Alert tone="good">{ok}</Alert>
        <Alert>{error}</Alert>

        <Card className="space-y-2">
          <p className="text-xs font-semibold uppercase text-neutral-500">1. Collecte</p>
          <p className="font-semibold">{vendeur?.business_name}</p>
          <p className="text-sm">{vendeur?.pickup_address}{vendeur?.pickup_landmark ? ` — ${vendeur.pickup_landmark}` : ""}</p>
          {vendeur?.phone && (
            <div className="flex gap-2">
              <LinkButton href={telLink(vendeur.phone)} variant="secondary" className="flex-1 text-sm" external>Appeler</LinkButton>
              <LinkButton href={whatsappLink(vendeur.phone, `Bonjour, je suis le livreur LA CENTRALE pour la commande ${o.ref}.`)} variant="secondary" className="flex-1 text-sm" external>WhatsApp</LinkButton>
            </div>
          )}
        </Card>

        <Card className="space-y-2">
          <p className="text-xs font-semibold uppercase text-neutral-500">2. Livraison</p>
          <p className="font-semibold">{o.recipient_name}</p>
          <p className="text-sm">{o.address || "Adresse pas encore confirmée"}{o.landmark ? ` — ${o.landmark}` : ""} ({o.zone})</p>
          <p className="text-sm text-neutral-600">Créneau : {o.slot || "à confirmer"}</p>
          {o.instructions && <p className="text-sm text-neutral-600">Consignes : {o.instructions}</p>}
          <p className="text-sm">Colis : {o.content || "—"}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {["collectee", "echec"].includes(o.status) && <>
              <LinkButton href={telLink(o.recipient_phone)} variant="secondary" className="flex-1 text-sm" external>Appeler</LinkButton>
              <LinkButton href={whatsappLink(o.recipient_phone, `Bonjour ${o.recipient_name}, je suis votre livreur LA CENTRALE pour la commande ${o.ref}. J'arrive bientôt.`)} variant="secondary" className="flex-1 text-sm" external>WhatsApp</LinkButton>
            </>}
            <LinkButton href={mapsUrl} variant="secondary" className="w-full text-sm" external>Itinéraire (Google Maps)</LinkButton>
          </div>
        </Card>

        <Card className="flex justify-between text-sm">
          <span>Votre gain : <b>{fcfa(o.livreur_amount)}</b></span>
          <span>{o.payment_mode === "prepaye" ? <Pill tone="good">Déjà payé</Pill> : <>À encaisser : <b>{fcfa(o.amount_to_collect)}</b></>}</span>
        </Card>

        {/* Actions selon l'état */}
        {o.status === "affectee" && mode !== "refuse" && timeout > 0 && o.assigned_at && (
          <p className="text-sm text-amber-800">
            Répondez avant {new Date(new Date(o.assigned_at).getTime() + timeout * 60000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" })} : sans réponse, la mission sera proposée à un autre livreur.
          </p>
        )}
        {o.status === "affectee" && mode !== "refuse" && (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="danger" onClick={() => setMode("refuse")}>Refuser</Button>
            <Button busy={busy} onClick={() => run("livreur_respond", { p_order: o.id, p_accept: true, p_reason: "" }, "Mission acceptée. Rendez-vous au point de collecte.")}>Accepter</Button>
            <p className="col-span-2 text-xs text-brand">⭐ Score : répondre vite compte pour votre réactivité. Un refus ou une absence de réponse la fait baisser.</p>
          </div>
        )}
        {o.status === "affectee" && mode === "refuse" && (
          <Card className="space-y-3">
            <p className="text-xs text-amber-800">⭐ Ce refus comptera dans votre réactivité. Si vous n&apos;êtes pas disponible, passez plutôt « hors service » depuis l&apos;accueil.</p>
            <Field label="Motif du refus"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Trop loin, panne…" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setMode("")}>Annuler</Button>
              <Button variant="danger" busy={busy} onClick={() => run("livreur_respond", { p_order: o.id, p_accept: false, p_reason: note }, "Mission refusée.")}>Confirmer le refus</Button>
            </div>
          </Card>
        )}

        {o.status === "acceptee" && (
          <Card className="space-y-3">
            <p className="font-semibold">Récupérer le colis</p>
            <p className="text-sm text-neutral-600">Montrez votre badge au commerçant. Il vous donne le code de collecte à 4 chiffres.</p>
            <Input inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code de collecte" className="text-center text-2xl tracking-[0.5em]" />
            <Button className="w-full" busy={busy} onClick={() => run("livreur_pickup", { p_order: o.id, p_code: code }, "Colis collecté : il est sous votre garde.")}>Valider la collecte</Button>
          </Card>
        )}

        {o.status === "collectee" && mode !== "fail" && (
          <Card className="space-y-3">
            <p className="font-semibold">Remettre le colis</p>
            <p className="text-sm text-neutral-600">Demandez au client son code de réception à 4 chiffres. Sans code, ne remettez pas le colis.</p>
            {o.slot && <p className="text-xs text-brand">⭐ Score : livrez avant la fin du créneau ({o.slot}) pour votre ponctualité. Présentez-vous et soyez courtois : le client vous notera juste après.</p>}
            <Input inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code du client" className="text-center text-2xl tracking-[0.5em]" />
            <Button className="w-full" busy={busy} onClick={() => run("livreur_deliver", { p_order: o.id, p_code: code }, "Livraison confirmée. Merci !")}>Confirmer la remise</Button>
            <Button variant="danger" className="w-full" onClick={() => setMode("fail")}>Signaler un problème de livraison</Button>
          </Card>
        )}
        {o.status === "collectee" && mode === "fail" && (
          <Card className="space-y-3">
            <p className="text-xs text-amber-800">⭐ Un échec compte dans votre fiabilité. Avant de le déclarer, appelez le client et, si besoin, le support : une solution existe souvent.</p>
            <Field label="Que se passe-t-il ?">
              <Select value={reason} onChange={(e) => setReason(e.target.value)}>{FAIL_REASONS.map((r) => <option key={r}>{r}</option>)}</Select>
            </Field>
            <Field label="Précisions"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Appelé 3 fois, sans réponse…" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setMode("")}>Retour</Button>
              <Button variant="danger" busy={busy} onClick={() => run("livreur_fail", { p_order: o.id, p_reason: reason, p_note: note }, "Échec enregistré. Le support est prévenu ; gardez le colis.")}>Enregistrer l&apos;échec</Button>
            </div>
          </Card>
        )}

        {o.status === "echec" && mode !== "retour" && (
          <Card className="space-y-3">
            <p className="font-semibold">Colis toujours sous votre garde</p>
            <p className="text-sm text-neutral-600">Le support organise une nouvelle présentation ou un retour au commerçant.</p>
            <Button className="w-full" busy={busy} onClick={() => run("livreur_pickup", { p_order: o.id, p_code: "" }, "Nouvelle présentation : vous pouvez livrer.")}>Nouvelle présentation au client</Button>
            <Button variant="secondary" className="w-full" onClick={() => setMode("retour")}>Rendre le colis au commerçant</Button>
          </Card>
        )}
        {o.status === "echec" && mode === "retour" && (
          <Card className="space-y-3">
            <p className="text-sm text-neutral-600">Le commerçant vous redonne son code de collecte pour confirmer qu&apos;il a récupéré le colis.</p>
            <Input inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code du commerçant" className="text-center text-2xl tracking-[0.5em]" />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setMode("")}>Retour</Button>
              <Button busy={busy} onClick={() => run("livreur_return", { p_order: o.id, p_code: code }, "Retour enregistré.")}>Confirmer le retour</Button>
            </div>
          </Card>
        )}

        {mustDeclare && (
          <Card className="space-y-3">
            <p className="font-semibold">Déclarer l&apos;encaissement</p>
            <p className="text-xs text-brand">⭐ Score : déclarez maintenant avec la référence, puis reversez dans les 24 heures pour votre rigueur financière.</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Moyen">
                <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                  {Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Montant (FCFA)"><Input inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/\D/g, "") })} /></Field>
            </div>
            {pay.method !== "especes" && <Field label="Référence de la transaction"><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>}
            <Button className="w-full" busy={busy} onClick={() => run("livreur_declare_payment", { p_order: o.id, p_method: pay.method, p_amount: Number(pay.amount || 0), p_reference: pay.reference }, "Encaissement déclaré.")}>Déclarer</Button>
          </Card>
        )}

        {payments.length > 0 && (
          <Card className="space-y-3">
            <p className="font-semibold">Encaissements</p>
            {payments.map((p) => (
              <div key={p.id} className="space-y-2 border-t border-neutral-100 pt-2 first:border-0 first:pt-0">
                <div className="flex items-center justify-between text-sm">
                  <span>{fcfa(p.amount)} · {PAYMENT_METHODS[p.method]}</span>
                  <Pill tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Pill>
                </div>
                {p.status === "declare" && (
                  <div className="flex gap-2">
                    <Input placeholder="Réf. du reversement au commerçant" value={remitRef[p.id] ?? ""} onChange={(e) => setRemitRef({ ...remitRef, [p.id]: e.target.value })} />
                    <Button busy={busy} onClick={() => run("livreur_remit", { p_payment: p.id, p_reference: remitRef[p.id] ?? "" }, "Reversement déclaré.")}>Reversé</Button>
                  </div>
                )}
              </div>
            ))}
            <p className="text-xs text-neutral-500">Une capture d&apos;écran seule ne confirme pas un paiement : indiquez toujours la référence.</p>
          </Card>
        )}

        <Card>
          <p className="mb-3 font-semibold">Historique</p>
          <Timeline events={events} />
        </Card>
        <LinkButton href={`/assistance?commande=${o.id}`} variant="secondary" className="w-full">Contacter le support</LinkButton>
      </Page>
    </>
  );
}
