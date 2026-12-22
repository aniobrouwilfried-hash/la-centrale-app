"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { CATEGORIES, uploadCommunityPhoto, type Category } from "@/lib/community";
import { errMsg, supabase } from "@/lib/supabase";
import { useZones } from "@/lib/zones";

/** Zone de rédaction : texte, rubrique, zone et jusqu'à 4 photos (ou un commentaire si parentId). */
export function Composer({ userId, myZone, parentId, staff, onDone, placeholder }: {
  userId: string; myZone?: string; parentId?: string; staff?: boolean; onDone: () => void; placeholder?: string;
}) {
  const zones = useZones();
  const [open, setOpen] = useState(!!parentId);
  const [body, setBody] = useState("");
  const [cat, setCat] = useState<Category>("discussion");
  const [zone, setZone] = useState(myZone ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const max = parentId ? 1 : 4;
  const cats = (Object.keys(CATEGORIES) as Category[]).filter((c) => c !== "annonce" || staff);

  async function submit() {
    setError("");
    if (!body.trim() && files.length === 0) return setError("Écrivez un message ou ajoutez une photo.");
    if (cat === "alerte" && !zone) return setError("Indiquez la zone de l'alerte.");
    setBusy(true);
    try {
      const photos = await Promise.all(files.map((f) => uploadCommunityPhoto(userId, f)));
      const { error } = await supabase().rpc("community_post", {
        p_body: body, p_category: parentId ? null : cat, p_zone: parentId ? null : (cat === "alerte" || cat === "bon_plan" ? zone : ""), p_photos: photos, p_parent: parentId ?? null,
      });
      if (error) throw error;
      setBody(""); setFiles([]); setCat("discussion"); if (!parentId) setOpen(false);
      onDone();
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left text-neutral-500 shadow-sm ring-1 ring-black/5">
        <span className="text-2xl">✍️</span> Quoi de neuf sur la route ?
      </button>
    );
  }
  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      {!parentId && (
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => (
            <button key={c} type="button" onClick={() => setCat(c)}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${cat === c ? `${CATEGORIES[c].color} ring-black/20` : "bg-white text-neutral-600 ring-black/10"}`}>
              {CATEGORIES[c].emoji} {CATEGORIES[c].label}
            </button>
          ))}
        </div>
      )}
      {!parentId && <p className="text-xs text-neutral-500">{CATEGORIES[cat].hint}</p>}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={parentId ? 2 : 4} maxLength={2000}
        placeholder={placeholder ?? (cat === "alerte" ? "Ex. : accident au carrefour de la Riviera 2, ça bouchonne vers Bonoumin" : cat === "entraide" ? "Votre question…" : "Partagez avec les autres livreurs…")}
        className="w-full rounded-xl border border-neutral-300 p-3 text-[15px] focus:border-brand focus:outline-none" />
      {!parentId && (cat === "alerte" || cat === "bon_plan") && (
        <select value={zone} onChange={(e) => setZone(e.target.value)} className="w-full rounded-xl border border-neutral-300 p-2 text-sm">
          <option value="">Zone…</option>
          {zones.map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}
        </select>
      )}
      {files.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          {files.map((f, i) => (
            <div key={i} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={URL.createObjectURL(f)} alt="" className="h-20 w-20 rounded-lg object-cover" />
              <button onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute -right-1 -top-1 h-6 w-6 rounded-full bg-black/70 text-xs text-white">✕</button>
            </div>
          ))}
        </div>
      )}
      <input ref={input} type="file" accept="image/*" multiple={max > 1} hidden
        onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, max)); e.target.value = ""; }} />
      <p className="text-xs text-neutral-500">🔒 Pas de numéro de téléphone en public : utilisez les messages privés.</p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="button" disabled={files.length >= max} onClick={() => input.current?.click()} className="rounded-xl px-3 py-2 text-sm ring-1 ring-black/10 disabled:opacity-40">📷 Photo{max > 1 ? ` (${files.length}/${max})` : ""}</button>
        {!parentId && <button type="button" onClick={() => setOpen(false)} className="px-2 text-sm text-neutral-500">Annuler</button>}
        <Button onClick={submit} busy={busy} className="ml-auto">{parentId ? "Répondre" : "Publier"}</Button>
      </div>
    </div>
  );
}
