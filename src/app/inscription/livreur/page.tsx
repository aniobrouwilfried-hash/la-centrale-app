"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Field, Input, Logo, Select } from "@/components/ui";
import { LivreurDocs } from "@/components/LivreurDocs";
import { HomeDeclare } from "@/components/HomeDeclare";
import { errMsg, supabase } from "@/lib/supabase";
import { isValidPhone, normalizePhone, phoneToLogin } from "@/lib/phone";
import { useZones } from "@/lib/zones";

export default function InscriptionLivreur() {
  const router = useRouter();
  const zones = useZones();
  const [f, setF] = useState({ full_name: "", phone: "", password: "", zone: "", vehicle_type: "moto", plate: "", emergency_contact: "" });
  const [accept, setAccept] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [step, setStep] = useState<2 | 3>(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isValidPhone(f.phone)) return setError("Numéro invalide : 10 chiffres, par exemple 0701020304.");
    if (f.password.length < 6) return setError("Le mot de passe doit contenir au moins 6 caractères.");
    if (!f.zone) return setError("Choisissez votre zone principale.");
    if (!accept) return setError("Vous devez accepter les conditions du pilote.");
    setBusy(true);
    const { data, error } = await supabase().auth.signUp({
      email: phoneToLogin(f.phone),
      password: f.password,
      options: { data: { role: "livreur", full_name: f.full_name.trim(), phone: normalizePhone(f.phone), zone: f.zone, vehicle_type: f.vehicle_type, plate: f.plate.trim(), emergency_contact: f.emergency_contact.trim() } },
    });
    setBusy(false);
    if (error || !data.user) return setError(errMsg(error));
    if (!data.session) return setError("Compte créé. La confirmation par e-mail doit être désactivée dans Supabase pour se connecter directement.");
    setUserId(data.user.id);
  }

  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-5 px-5 py-8">
      <div className="text-center"><Link href="/"><Logo /></Link></div>
      {!userId ? (
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <h1 className="text-xl font-bold">Inscription livreur</h1>
            <p className="text-sm text-neutral-600">Étape 1 sur 3 : vos informations. L&apos;inscription est gratuite.</p>
            <Field label="Nom et prénoms"><Input value={f.full_name} onChange={set("full_name")} required autoComplete="name" /></Field>
            <Field label="Numéro de téléphone" hint="Il sert d'identifiant de connexion.">
              <Input inputMode="tel" value={f.phone} onChange={set("phone")} required placeholder="07 01 02 03 04" />
            </Field>
            <Field label="Mot de passe" hint="Au moins 6 caractères."><Input type="password" value={f.password} onChange={set("password")} required autoComplete="new-password" /></Field>
            <Field label="Zone de travail principale" hint="Là où vous préférez livrer.">
              <Select value={f.zone} onChange={set("zone")} required>
                <option value="">Choisir…</option>
                {zones.map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Véhicule">
                <Select value={f.vehicle_type} onChange={set("vehicle_type")}>
                  <option value="moto">Moto</option><option value="voiture">Voiture</option>
                  <option value="tricycle">Tricycle</option><option value="velo">Vélo</option><option value="a_pied">À pied</option>
                </Select>
              </Field>
              <Field label="Immatriculation"><Input value={f.plate} onChange={set("plate")} required={["moto", "voiture", "tricycle"].includes(f.vehicle_type)} /></Field>
            </div>
            <Field label="Contact en cas d'urgence" hint="Nom et numéro d'un proche."><Input value={f.emergency_contact} onChange={set("emergency_contact")} required /></Field>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
              <span>J&apos;accepte les conditions du pilote : mes informations sont vérifiées par LA CENTRALE, mes pièces ne sont vues que par l&apos;équipe de vérification, mon domicile sera vérifié par trois contrôles de position en soirée, et ma position n&apos;est pas suivie en continu.</span>
            </label>
            <Alert>{error}</Alert>
            <Button type="submit" busy={busy} className="w-full">Continuer</Button>
          </form>
        </Card>
      ) : step === 2 ? (
        <Card>
          <h1 className="mb-1 text-xl font-bold">Vos documents</h1>
          <p className="mb-4 text-sm text-neutral-600">Étape 2 sur 3 : photo, carte d&apos;identité recto et verso{["moto", "voiture", "tricycle"].includes(f.vehicle_type) ? ", permis de conduire" : ""}.</p>
          <LivreurDocs userId={userId} have={{ photo: false, idFront: false, idBack: false, license: false, vehicle: f.vehicle_type }} onDone={() => setStep(3)} />
          <button onClick={() => setStep(3)} className="mt-4 w-full text-center text-sm text-neutral-600 underline">Plus tard</button>
        </Card>
      ) : (
        <Card>
          <h1 className="mb-1 text-xl font-bold">Votre domicile</h1>
          <p className="mb-4 text-sm text-neutral-600">Étape 3 sur 3. Si vous n&apos;êtes pas chez vous en ce moment, faites-le plus tard depuis votre espace (rubrique « Mon domicile »).</p>
          <HomeDeclare onDone={() => router.replace("/livreur")} />
          <button onClick={() => router.replace("/livreur")} className="mt-4 w-full text-center text-sm text-neutral-600 underline">Je ne suis pas chez moi : plus tard</button>
        </Card>
      )}
    </main>
  );
}
