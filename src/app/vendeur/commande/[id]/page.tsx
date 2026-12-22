"use client";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input, LinkButton, Loading, Page, Pill, TopBar } from "@/components/ui";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { Timeline, type OrderEvent } from "@/components/Timeline";
import { PAYMENT_METHODS, PAYMENT_STATUS, fcfa } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { telLink, whatsappLink } from "@/lib/phone";
import { usePolling, useProfile } from "@/lib/session";
import type { Livreur, Order, Payment } from "@/lib/types";

function Detail() {
  const { id } = useParams<{ id: string }>();
  const isNew = useSearchParams().get("nouvelle") === "1";
  const { profile } = useProfile(["vendeur"]);
  const [o, setO] = useState<Order | null>(null);
  const [secrets, setSecrets] = useState<{ pickup_code: string; client_token: string } | null>(null);
  const [livreur, setLivreur] = useState<(Pick<Livreur, "id" | "badge_code" | "photo_path" | "status" | "zone" | "vehicle_type" | "plate"> & { full_name?: string; phone?: string }) | null>(null);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelMode, setCancelMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const sb = supabase();
    const { data } = await sb.from("orders").select("*").eq("id", id).single();
    const order = data as Order | null;
    setO(order);
    if (!order) return;
    const [{ data: s }, { data: ev }, { data: p }] = await Promise.all([
      sb.rpc("vendeur_order_secrets", { p_order: id }),
      sb.from("order_events").select("*").eq("order_id", id).order("id"),
      sb.from("payments").select("*").eq("order_id", id).order("declared_at"),
    ]);
    setSecrets(((s as { pickup_code: string; client_token: string }[]) ?? [])[0] ?? null);
    setEvents((ev as OrderEvent[]) ?? []);
    setPayments((p as Payment[]) ?? []);
    if (order.livreur_id) {
      const [{ data: l }, { data: lp }] = await Promise.all([
        sb.rpc("vendeur_order_livreur", { p_order: id }).maybeSingle(),
        sb.from("profiles").select("full_name, phone").eq("id", order.livreur_id).single(),
      ]);
      setLivreur(l ? { ...(l as Livreur), ...(lp ?? {}) } : null);
    } else setLivreur(null);
  }, [id]);
  useEffect(() => { if (profile) load(); }, [profile, load]);
  usePolling(load, 30000, !!profile);

  if (!o) return <><TopBar back="/vendeur" title="Commande" /><Loading /></>;
  const clientUrl = secrets && typeof window !== "undefined" ? `${window.location.origin}/c/${secrets.client_token}` : "";
  const message = `Bonjour ${o.recipient_name}, votre commande va vous être livrée par LA CENTRALE. Merci de confirmer votre adresse et votre créneau ici : ${clientUrl}`;

  async function cancel() {
    setBusy(true); setError("");
    const { error } = await supabase().rpc("vendeur_cancel", { p_order: id, p_reason: cancelReason });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setCancelMode(false); load();
  }

  return (
    <>
      <TopBar back="/vendeur" title={o.ref} right={<OrderStatusPill status={o.status} />} />
      <Page>
        {isNew && o.status === "en_attente_client" && <Alert tone="good">Commande créée. Envoyez maintenant le lien de confirmation au client.</Alert>}
        <Alert>{error}</Alert>

        {o.status === "en_attente_client" && secrets && (
          <Card className="space-y-3">
            <p className="font-semibold">1. Envoyer le lien au client</p>
            <p className="text-sm text-neutral-600">Le client confirme son adresse, son repère sur la carte et son créneau. Sans confirmation, aucun livreur n&apos;est envoyé.</p>
            <LinkButton href={whatsappLink(o.recipient_phone, message)} external variant="accent" className="w-full">Envoyer par WhatsApp</LinkButton>
            <Button variant="secondary" className="w-full" onClick={async () => { await navigator.clipboard.writeText(clientUrl); setCopied(true); }}>
              {copied ? "Lien copié" : "Copier le lien"}
            </Button>
          </Card>
        )}

        {secrets && ["confirmee", "affectee", "acceptee", "echec"].includes(o.status) && (
          <Card className="space-y-2 text-center">
            <p className="font-semibold">Code de collecte</p>
            <p className="font-mono text-4xl font-bold tracking-[0.3em] text-brand">{secrets.pickup_code}</p>
            <p className="text-sm text-neutral-600">Donnez ce code au livreur seulement après avoir vérifié son badge et remis le colis.{o.status === "echec" ? " En cas de retour, redonnez-le au livreur quand il vous rend le colis." : ""}</p>
          </Card>
        )}

        {livreur && (
          <Card className="space-y-2">
            <p className="font-semibold">Livreur</p>
            <p>{livreur.full_name} · <span className="font-mono">{livreur.badge_code}</span></p>
            <div className="flex gap-2">
              <LinkButton href={`/badge/${livreur.badge_code}`} variant="secondary" className="flex-1 text-sm">Vérifier le badge</LinkButton>
              {livreur.phone && <LinkButton href={telLink(livreur.phone)} external variant="secondary" className="flex-1 text-sm">Appeler</LinkButton>}
            </div>
          </Card>
        )}

        <Card className="space-y-1 text-sm">
          <p className="font-semibold">{o.recipient_name} · {o.recipient_phone}</p>
          <p>{o.address || "Adresse à confirmer par le client"}{o.landmark ? ` — ${o.landmark}` : ""} ({o.zone})</p>
          <p>Créneau : {o.slot || "à choisir par le client"}</p>
          <p>Colis : {o.content} · valeur {fcfa(o.declared_value)}</p>
          <p>Frais de livraison : {fcfa(o.delivery_fee)}</p>
          <p>{o.payment_mode === "prepaye" ? "Article déjà payé" : `À encaisser par le livreur : ${fcfa(o.amount_to_collect)}`}</p>
        </Card>

        {payments.length > 0 && (
          <Card className="space-y-2">
            <p className="font-semibold">Encaissement</p>
            {payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between text-sm">
                <span>{fcfa(p.amount)} · {PAYMENT_METHODS[p.method]}{p.remit_reference ? ` · reversé réf. ${p.remit_reference}` : ""}</span>
                <Pill tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Pill>
              </div>
            ))}
          </Card>
        )}

        <Card><p className="mb-3 font-semibold">Suivi</p><Timeline events={events} /></Card>

        {["en_attente_client", "confirmee", "affectee", "acceptee"].includes(o.status) && (!cancelMode ? (
          <Button variant="danger" className="w-full" onClick={() => setCancelMode(true)}>Annuler la commande</Button>
        ) : (
          <Card className="space-y-3">
            <Field label="Motif de l'annulation"><Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setCancelMode(false)}>Retour</Button>
              <Button variant="danger" busy={busy} onClick={cancel}>Confirmer</Button>
            </div>
          </Card>
        ))}
        <LinkButton href={`/assistance?commande=${o.id}`} variant="secondary" className="w-full">Ouvrir une réclamation</LinkButton>
      </Page>
    </>
  );
}

export default function Page_() { return <Suspense><Detail /></Suspense>; }
