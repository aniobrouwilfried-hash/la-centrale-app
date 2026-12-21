"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Field, Input, Logo, Select } from "@/components/ui";
import { errMsg, supabase } from "@/lib/supabase";
import { isValidPhone, normalizePhone, phoneToLogin } from "@/lib/phone";
import { useZones } from "@/lib/zones";

export default function InscriptionVendeur() {
  const router = useRouter();
  const zones = useZones();
  const [f, setF] = useState({ full_name: "", phone: "", password: "", business_name: "", pickup_address: "", pickup_landmark: "", zone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isValidPhone(f.phone)) return setError("Numéro invalide : 10 chiffres, par exemple 0701020304.");
    if (f.password.length < 6) return setError("Le mot de passe doit contenir au moins 6 caractères.");
    setBusy(true);
    const { data, error } = await supabase().auth.signUp({
      email: phoneToLogin(f.phone),
      password: f.password,
      options: { data: { role: "vendeur", full_name: f.full_name.trim(), phone: normalizePhone(f.phone), business_name: f.business_name.trim(), pickup_address: f.pickup_address.trim(), pickup_landmark: f.pickup_landmark.trim(), zone: f.zone } },
    });
    setBusy(false);
    if (error || !data.user) return setError(errMsg(error));
    if (!data.session) return setError("Compte créé. La confirmation par e-mail doit être désactivée dans Supabase pour se connecter directement.");
    router.replace("/vendeur");
  }

  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-5 px-5 py-8">
      <div className="text-center"><Link href="/"><Logo /></Link></div>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <h1 className="text-xl font-bold">Inscription commerçant</h1>
          <p className="text-sm text-neutral-600">Votre compte sera activé par l&apos;équipe LA CENTRALE avant votre première commande.</p>
          <Field label="Nom du commerce"><Input value={f.business_name} onChange={set("business_name")} required /></Field>
          <Field label="Votre nom et prénoms"><Input value={f.full_name} onChange={set("full_name")} required /></Field>
          <Field label="Numéro de téléphone" hint="Il sert d'identifiant de connexion."><Input inputMode="tel" value={f.phone} onChange={set("phone")} required placeholder="07 01 02 03 04" /></Field>
          <Field label="Mot de passe"><Input type="password" value={f.password} onChange={set("password")} required autoComplete="new-password" /></Field>
          <Field label="Adresse de collecte"><Input value={f.pickup_address} onChange={set("pickup_address")} required placeholder="Angré 7e tranche, immeuble…" /></Field>
          <Field label="Repère"><Input value={f.pickup_landmark} onChange={set("pickup_landmark")} placeholder="Face à la pharmacie…" /></Field>
          <Field label="Zone">
            <Select value={f.zone} onChange={set("zone")} required>
              <option value="">Choisir…</option>
              {zones.map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}
            </Select>
          </Field>
          <Alert>{error}</Alert>
          <Button type="submit" busy={busy} className="w-full">Créer mon compte</Button>
        </form>
      </Card>
    </main>
  );
}
