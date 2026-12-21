"use client";
import { useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { errMsg, supabase } from "@/lib/supabase";
import { compressImage } from "@/lib/image";

/** Envoi de la photo de profil et de la pièce d'identité du livreur. */
export function LivreurDocs({ userId, hasPhoto, hasIdDoc, onDone }: { userId: string; hasPhoto: boolean; hasIdDoc: boolean; onDone: () => void }) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [idDoc, setIdDoc] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
    if (!photo && !idDoc) return setError("Ajoutez au moins un document.");
    setBusy(true);
    try {
      const photoPath = photo ? await upload("photos", photo, "photo") : null;
      const idPath = idDoc ? await upload("pieces", idDoc, "piece") : null;
      const { error } = await supabase().rpc("livreur_update_profile", {
        p_vehicle: null, p_plate: null, p_zone: null, p_emergency: null, p_photo: photoPath, p_id_doc: idPath,
      });
      if (error) throw error;
      onDone();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={`Photo de vous, visage bien visible${hasPhoto ? " (déjà envoyée)" : ""}`} hint="Elle apparaîtra sur votre badge.">
        <Input type="file" accept="image/*" capture="user" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      </Field>
      <Field label={`Pièce d'identité (CNI, passeport ou permis)${hasIdDoc ? " (déjà envoyée)" : ""}`} hint="Visible uniquement par l'équipe de vérification.">
        <Input type="file" accept="image/*" capture="environment" onChange={(e) => setIdDoc(e.target.files?.[0] ?? null)} />
      </Field>
      <Alert>{error}</Alert>
      <Button type="submit" busy={busy} className="w-full">Envoyer mes documents</Button>
    </form>
  );
}
