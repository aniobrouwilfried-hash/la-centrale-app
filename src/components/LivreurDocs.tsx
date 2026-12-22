"use client";
import { useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { errMsg, supabase } from "@/lib/supabase";
import { compressImage } from "@/lib/image";

export type DocsState = { photo: boolean; idFront: boolean; idBack: boolean; license: boolean; vehicle: string };

export const needsLicense = (vehicle: string) => ["moto", "voiture", "tricycle"].includes(vehicle);
export const docsComplete = (d: DocsState) => d.photo && d.idFront && d.idBack && (!needsLicense(d.vehicle) || d.license);

type Key = "photo" | "idFront" | "idBack" | "license";

/** Envoi des documents du livreur : photo, CNI recto et verso, permis de conduire. */
export function LivreurDocs({ userId, have, onDone, force }: { userId: string; have: DocsState; onDone: () => void; force?: boolean }) {
  const [files, setFiles] = useState<Partial<Record<Key, File>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lic = needsLicense(have.vehicle);

  async function upload(bucket: "photos" | "pieces", file: File, prefix: string) {
    const blob = await compressImage(file);
    const path = `${userId}/${prefix}-${Date.now()}.jpg`;
    const { error } = await supabase().storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
    return path;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!Object.values(files).some(Boolean)) return setError("Ajoutez au moins un document.");
    setBusy(true);
    try {
      const [photo, idFront, idBack, license] = await Promise.all([
        files.photo ? upload("photos", files.photo, "photo") : null,
        files.idFront ? upload("pieces", files.idFront, "cni-recto") : null,
        files.idBack ? upload("pieces", files.idBack, "cni-verso") : null,
        files.license ? upload("pieces", files.license, "permis") : null,
      ]);
      const { error } = await supabase().rpc("livreur_set_docs", { p_photo: photo, p_id_front: idFront, p_id_back: idBack, p_license: license });
      if (error) throw error;
      setFiles({});
      onDone();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const item = (k: Key, label: string, hint: string, already: boolean, capture: "user" | "environment") =>
    (force || !already) && (
      <Field key={k} label={`${label}${already ? " (déjà envoyé, vous pouvez le remplacer)" : ""}`} hint={hint}>
        <Input type="file" accept="image/*" capture={capture} onChange={(e) => setFiles({ ...files, [k]: e.target.files?.[0] })} />
      </Field>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      {item("photo", "Photo de vous, visage bien visible", "Elle apparaîtra sur votre badge.", have.photo, "user")}
      {item("idFront", "Carte d'identité : recto", "Face avec la photo, bien à plat et lisible.", have.idFront, "environment")}
      {item("idBack", "Carte d'identité : verso", "Le dos de la même carte.", have.idBack, "environment")}
      {lic && item("license", "Permis de conduire", "Obligatoire pour la moto, la voiture et le tricycle.", have.license, "environment")}
      <p className="text-xs text-neutral-500">Les pièces ne sont visibles que par l&apos;équipe de vérification, et chaque consultation est enregistrée.</p>
      <Alert>{error}</Alert>
      <Button type="submit" busy={busy} className="w-full">Envoyer mes documents</Button>
    </form>
  );
}

export function docsOf(l: { photo_path: string | null; id_doc_path: string | null; id_back_path: string | null; license_path: string | null; vehicle_type: string }): DocsState {
  return { photo: !!l.photo_path, idFront: !!l.id_doc_path, idBack: !!l.id_back_path, license: !!l.license_path, vehicle: l.vehicle_type };
}
