"use client";
import { useState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { COMMUNES } from "@/lib/labels";
import { bestPosition, type Fix } from "@/lib/geo";
import { errMsg, supabase } from "@/lib/supabase";

/** Déclaration du domicile : commune, quartier et position GPS prise sur place. */
export function HomeDeclare({ commune: c0 = "", quartier: q0 = "", onDone }: { commune?: string; quartier?: string; onDone: () => void }) {
  const [commune, setCommune] = useState(c0);
  const [quartier, setQuartier] = useState(q0);
  const [fix, setFix] = useState<Fix | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function locate() {
    setError(""); setLocating(true); setFix(null);
    try { setFix(await bestPosition(20000, 25, setFix)); } catch (e) { setError(errMsg(e)); } finally { setLocating(false); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!commune || !quartier.trim()) return setError("Indiquez votre commune et votre quartier.");
    if (!fix) return setError("Prenez d'abord la position de votre domicile.");
    if (fix.accuracy > 150) return setError("Position trop imprécise : approchez-vous d'une fenêtre ou sortez devant chez vous, puis reprenez la position.");
    setBusy(true);
    const { error } = await supabase().rpc("livreur_set_home", { p_commune: commune, p_quartier: quartier.trim(), p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy });
    setBusy(false);
    if (error) return setError(errMsg(error));
    onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Commune">
          <Select value={commune} onChange={(e) => setCommune(e.target.value)} required>
            <option value="">Choisir…</option>
            {COMMUNES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Quartier" hint="Ex. Angré 8e tranche">
          <Input value={quartier} onChange={(e) => setQuartier(e.target.value)} required maxLength={80} />
        </Field>
      </div>
      <div className="space-y-2 rounded-xl bg-brand-light/50 p-3 text-sm">
        <p className="font-semibold">Position de votre domicile</p>
        <p className="text-neutral-700">Faites-le <b>chez vous</b>, GPS activé. La position sera vérifiée par trois contrôles surprises, en soirée, les trois prochains jours.</p>
        <Button type="button" variant="secondary" busy={locating} onClick={locate} className="w-full">
          {fix ? "Reprendre la position" : "Prendre la position de mon domicile"}
        </Button>
        {fix && (
          <p className={fix.accuracy <= 50 ? "text-green-800" : fix.accuracy <= 150 ? "text-amber-800" : "text-red-700"}>
            Position {locating ? "en cours d'affinage" : "obtenue"} : précision ± {fix.accuracy} m{fix.accuracy > 150 ? " (trop imprécise)" : ""}.
          </p>
        )}
      </div>
      <Alert>{error}</Alert>
      <Button type="submit" busy={busy} className="w-full">Enregistrer mon domicile</Button>
    </form>
  );
}
