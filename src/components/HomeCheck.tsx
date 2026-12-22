"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Button } from "@/components/ui";
import { bestPosition } from "@/lib/geo";
import { errMsg, supabase } from "@/lib/supabase";
import { enablePush, pushState, refreshPush, type PushState } from "@/lib/push";

type Open = { id: string; expires_at: string; done: number; required: number };

/** Contrôle du domicile ouvert en ce moment : le livreur envoie sa position. */
export function HomeCheckBanner({ onAnswered, compact }: { onAnswered?: () => void; compact?: boolean }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "info"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase().rpc("livreur_open_check");
    const o = (data as Open[] | null)?.[0] ?? null;
    setOpen(o);
    if (o && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([200, 100, 200]);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  async function send() {
    if (!open) return;
    setBusy(true); setMsg({ tone: "info", text: "Recherche de votre position…" });
    try {
      const fix = await bestPosition(20000, 25);
      const { data, error } = await supabase().rpc("livreur_answer_check", { p_check: open.id, p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy });
      if (error) throw error;
      const r = data as string;
      setMsg(r === "valide" ? { tone: "good", text: "Bravo, votre domicile est vérifié !" }
        : r === "reussi" ? { tone: "good", text: `Contrôle réussi (${open.done + 1} sur ${open.required}).` }
        : { tone: "bad", text: "Position trop éloignée de votre domicile déclaré. L'équipe va revoir votre dossier." });
      setOpen(null);
      onAnswered?.();
    } catch (e) {
      setMsg({ tone: "bad", text: errMsg(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!open) return msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null;
  const until = new Date(open.expires_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="space-y-2 rounded-2xl bg-accent p-4 text-white shadow-lg">
      <p className="text-lg font-bold">📍 Contrôle du domicile</p>
      <p className="text-sm">Depuis chez vous, envoyez votre position avant <b>{until}</b>. Contrôle {open.done + 1} sur {open.required}.</p>
      <Button onClick={send} busy={busy} variant="secondary" className="w-full">Envoyer ma position</Button>
      {msg && <p className="text-sm">{msg.text}</p>}
      {compact && <Link href="/livreur/domicile" className="block text-center text-xs underline">En savoir plus</Link>}
    </div>
  );
}

/** Activation des notifications sur le téléphone. */
export function PushCard() {
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { pushState().then(setSt); refreshPush().catch(() => {}); }, []);
  if (!st || st === "actif" || st === "indisponible") return null;
  return (
    <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <p className="font-semibold">🔔 Activez les notifications</p>
      {st === "a_installer" && <p className="text-sm text-neutral-700">Sur iPhone, ajoutez d&apos;abord LA CENTRALE à l&apos;écran d&apos;accueil (Partager → Sur l&apos;écran d&apos;accueil), puis ouvrez-la depuis l&apos;icône.</p>}
      {st === "refuse" && <p className="text-sm text-neutral-700">Les notifications sont bloquées : autorisez-les pour ce site dans les réglages du navigateur.</p>}
      {st === "inactif" && (
        <>
          <p className="text-sm text-neutral-700">Pour être prévenu des missions et des contrôles du domicile, même téléphone en veille.</p>
          <Button busy={busy} className="w-full" onClick={async () => {
            setBusy(true); setError("");
            try { await enablePush(); setSt(await pushState()); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
          }}>Activer les notifications</Button>
        </>
      )}
      <Alert>{error}</Alert>
    </div>
  );
}
