"use client";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input, Loading, Logo, Select, Textarea, LinkButton } from "@/components/ui";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { SLOTS, fcfa, type OrderStatus } from "@/lib/labels";
import { errMsg, publicPhotoUrl, supabase } from "@/lib/supabase";
import { telLink } from "@/lib/phone";

const MapPicker = dynamic(() => import("@/components/MapPicker"), { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-xl bg-neutral-100" /> });

type ClientOrder = {
  ref: string; status: OrderStatus; business_name: string; recipient_name: string; address: string; landmark: string;
  lat: number | null; lng: number | null; zone: string; content: string; payment_mode: "prepaye" | "a_la_livraison";
  amount_to_collect: number; slot: string; instructions: string; delivery_code: string | null;
  livreur_name: string | null; livreur_badge: string | null; livreur_photo: string | null; livreur_phone: string | null; support_phone: string;
};

export default function ClientPage() {
  const { token } = useParams<{ token: string }>();
  const [o, setO] = useState<ClientOrder | null | undefined>(undefined);
  const [f, setF] = useState({ address: "", landmark: "", slot: "", instructions: "" });
  const [pos, setPos] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [editing, setEditing] = useState(false);
  const [report, setReport] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [rated, setRated] = useState<number | null>(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase().rpc("client_get_order", { p_token: token });
    const order = ((data as ClientOrder[]) ?? [])[0] ?? null;
    setO(order);
    if (order && (order.status === "livree" || order.status === "cloturee")) {
      const { data: r } = await supabase().rpc("client_rating", { p_token: token });
      setRated((r as number | null) ?? null);
    }
    if (order) {
      setF((s) => s.address || s.landmark ? s : { address: order.address, landmark: order.landmark, slot: order.slot, instructions: order.instructions });
      setPos((p) => p.lat != null ? p : { lat: order.lat, lng: order.lng });
    }
  }, [token]);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  async function rate() {
    setError(""); setOk("");
    if (!stars) return setError("Choisissez une note de 1 à 5 étoiles.");
    setBusy(true);
    const { error } = await supabase().rpc("client_rate", { p_token: token, p_stars: stars, p_comment: comment });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setRated(stars);
    setOk(stars <= 2 ? "Merci. Nous sommes désolés : l'équipe LA CENTRALE va examiner votre retour." : "Merci pour votre avis !");
  }

  function locate() {
    setError("");
    if (!navigator.geolocation) return setError("Votre téléphone ne permet pas la localisation : touchez la carte.");
    navigator.geolocation.getCurrentPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setError("Localisation refusée ou indisponible : touchez la carte à l'endroit de livraison."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setOk("");
    if (!f.address.trim()) return setError("Indiquez votre adresse (quartier, rue, immeuble).");
    if (!f.slot) return setError("Choisissez un créneau.");
    setBusy(true);
    const { error } = await supabase().rpc("client_confirm", {
      p_token: token, p_address: f.address, p_landmark: f.landmark, p_lat: pos.lat, p_lng: pos.lng, p_slot: f.slot, p_instructions: f.instructions,
    });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setEditing(false);
    setOk("Merci, votre livraison est confirmée.");
    load();
  }

  async function sendReport() {
    setBusy(true); setError("");
    const { error } = await supabase().rpc("client_report", { p_token: token, p_description: report });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setReport(""); setShowReport(false); setOk("Votre signalement a été transmis au support LA CENTRALE.");
  }

  if (o === undefined) return <Loading />;
  if (o === null) return (
    <main className="mx-auto max-w-md space-y-4 px-5 py-10 text-center"><Logo /><Alert>Ce lien est invalide ou a expiré.</Alert></main>
  );

  const canEdit = ["en_attente_client", "confirmee", "echec"].includes(o.status);
  const showForm = o.status === "en_attente_client" || editing;

  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 py-6">
      <div className="text-center"><Logo /></div>
      <Card className="space-y-1">
        <div className="flex items-center justify-between gap-2"><p className="font-semibold">Bonjour {o.recipient_name}</p><OrderStatusPill status={o.status} /></div>
        <p className="text-sm text-neutral-600">Commande {o.ref} de <b>{o.business_name}</b> : {o.content}</p>
        <p className="text-sm">{o.payment_mode === "prepaye" ? "Déjà payée." : `À payer à la livraison : ${fcfa(o.amount_to_collect)} (espèces ou mobile money).`}</p>
      </Card>
      <Alert tone="good">{ok}</Alert>
      <Alert>{error}</Alert>

      {o.delivery_code && (
        <Card className="space-y-2 text-center">
          <p className="font-semibold">Votre code de réception</p>
          <p className="font-mono text-5xl font-bold tracking-[0.3em] text-brand">{o.delivery_code}</p>
          <p className="text-sm text-neutral-600">Donnez ce code au livreur uniquement quand vous avez le colis en main.</p>
        </Card>
      )}

      {o.livreur_badge && (
        <Card className="flex items-center gap-3">
          {o.livreur_photo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={publicPhotoUrl(o.livreur_photo)!} alt="Photo du livreur" className="h-16 w-14 rounded-lg object-cover" />
            : <div className="h-16 w-14 rounded-lg bg-neutral-100" />}
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Votre livreur : {o.livreur_name}</p>
            <a className="text-sm font-semibold text-brand underline" href={`/badge/${o.livreur_badge}`}>Badge {o.livreur_badge} — vérifier</a>
          </div>
          {o.livreur_phone && <LinkButton href={telLink(o.livreur_phone)} external variant="secondary" className="text-sm">Appeler</LinkButton>}
        </Card>
      )}

      {(o.status === "livree" || o.status === "cloturee") && (
        <Card className="space-y-3 text-center">
          {rated ? (
            <p className="text-sm">Votre note : <span className="text-xl text-amber-500">{"★".repeat(rated)}{"☆".repeat(5 - rated)}</span></p>
          ) : (
            <>
              <p className="font-semibold">Comment s&apos;est passée la livraison ?</p>
              <div className="flex justify-center gap-1" role="radiogroup" aria-label="Note de 1 à 5 étoiles">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} étoile${n > 1 ? "s" : ""}`}
                    className={`text-4xl ${n <= stars ? "text-amber-500" : "text-neutral-300"}`} onClick={() => setStars(n)}>★</button>
                ))}
              </div>
              <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Un commentaire ? (facultatif)" />
              <Button className="w-full" busy={busy} onClick={rate}>Envoyer ma note</Button>
              <p className="text-xs text-neutral-500">Votre note aide LA CENTRALE à confier les livraisons aux meilleurs livreurs.</p>
            </>
          )}
        </Card>
      )}

      {showForm ? (
        <Card>
          <form onSubmit={confirm} className="space-y-4">
            <p className="font-semibold">{o.status === "en_attente_client" ? "Confirmez votre livraison" : "Modifier ma livraison"}</p>
            <Field label="Adresse"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="Quartier, rue, immeuble, porte" /></Field>
            <Field label="Repère"><Input value={f.landmark} onChange={(e) => setF({ ...f, landmark: e.target.value })} placeholder="Face à la pharmacie, portail bleu…" /></Field>
            <div className="space-y-2">
              <p className="text-sm font-semibold">Point de livraison sur la carte</p>
              <MapPicker lat={pos.lat} lng={pos.lng} onPick={(lat, lng) => setPos({ lat, lng })} />
              <Button type="button" variant="secondary" className="w-full" onClick={locate}>Utiliser ma position actuelle</Button>
              <p className="text-xs text-neutral-500">Votre position sert uniquement à guider le livreur pour cette commande.</p>
            </div>
            <Field label="Créneau">
              <Select value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value })}>
                <option value="">Choisir…</option>
                {SLOTS.map((s) => <option key={s}>{s}</option>)}
              </Select>
            </Field>
            <Field label="Consignes pour le livreur"><Textarea rows={2} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
            <Button type="submit" busy={busy} className="w-full">Confirmer</Button>
          </form>
        </Card>
      ) : (
        <Card className="space-y-1 text-sm">
          <p className="font-semibold">Livraison prévue</p>
          <p>{o.address}{o.landmark ? ` — ${o.landmark}` : ""}</p>
          <p>Créneau : {o.slot}</p>
          {canEdit && <Button variant="secondary" className="mt-2 w-full" onClick={() => setEditing(true)}>Modifier l&apos;adresse ou le créneau</Button>}
        </Card>
      )}

      {!showReport ? (
        <Button variant="danger" className="w-full" onClick={() => setShowReport(true)}>Signaler un problème</Button>
      ) : (
        <Card className="space-y-3">
          <Field label="Que se passe-t-il ?"><Textarea rows={3} value={report} onChange={(e) => setReport(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setShowReport(false)}>Annuler</Button>
            <Button busy={busy} onClick={sendReport}>Envoyer</Button>
          </div>
        </Card>
      )}
      {o.support_phone && <p className="text-center text-sm text-neutral-600">Support LA CENTRALE : <a className="font-semibold text-brand" href={`tel:${o.support_phone}`}>{o.support_phone}</a></p>}
    </main>
  );
}
