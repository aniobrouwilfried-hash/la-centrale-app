"use client";
import { useEffect, useState } from "react";
import { supabase, publicPhotoUrl } from "./supabase";
import { compressImage } from "./image";

export type Member = { id: string; name: string; staff: boolean; photo: string | null; badge: string | null; zone: string | null };
export type CPost = {
  id: string; parent_id: string | null; author: Member; mine: boolean; category: Category; zone: string; body: string; photos: string[];
  pinned: boolean; hidden: boolean; hidden_reason: string; created_at: string; edited_at: string | null; expires_at: string | null;
  best_answer_id: string | null; comments: number; reactions: Partial<Record<Reaction, number>>; my_reactions: Reaction[];
};
export type Category = "discussion" | "entraide" | "alerte" | "bon_plan" | "annonce";
export type Reaction = "utile" | "bravo" | "merci" | "confirme";

export const CATEGORIES: Record<Category, { label: string; emoji: string; hint: string; color: string }> = {
  discussion: { label: "Discussion", emoji: "💬", hint: "Partagez votre journée, une idée, une photo.", color: "bg-neutral-100 text-neutral-800" },
  entraide: { label: "Entraide", emoji: "🤝", hint: "Posez une question, la communauté vous répond.", color: "bg-sky-100 text-sky-900" },
  alerte: { label: "Alerte route", emoji: "⚠️", hint: "Embouteillage, contrôle, inondation, route barrée… visible 6 h.", color: "bg-red-100 text-red-900" },
  bon_plan: { label: "Bon plan", emoji: "💡", hint: "Garage, carburant, pièces, astuce pour gagner du temps.", color: "bg-amber-100 text-amber-900" },
  annonce: { label: "Annonce", emoji: "📣", hint: "Message officiel de LA CENTRALE.", color: "bg-brand-light text-brand-dark" },
};
export const REACTIONS: Record<Reaction, { emoji: string; label: string }> = {
  utile: { emoji: "👍", label: "Utile" },
  bravo: { emoji: "👏", label: "Bravo" },
  merci: { emoji: "🙏", label: "Merci" },
  confirme: { emoji: "✅", label: "Je confirme" },
};

/** Nom affiché : l'équipe parle toujours au nom de LA CENTRALE, jamais au nom d'un agent. */
export function displayName(m: Pick<Member, "name" | "staff">) {
  return m.staff ? "LA CENTRALE" : m.name;
}

export function avatarUrl(m: Pick<Member, "photo">) {
  return publicPhotoUrl(m.photo);
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
}

export function timeAgo(s: string) {
  const d = (Date.now() - new Date(s).getTime()) / 1000;
  if (d < 60) return "à l'instant";
  if (d < 3600) return `il y a ${Math.floor(d / 60)} min`;
  if (d < 86400) return `il y a ${Math.floor(d / 3600)} h`;
  if (d < 7 * 86400) return `il y a ${Math.floor(d / 86400)} j`;
  return new Date(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/** Envoie une photo (compressée) dans l'espace privé de la communauté. */
export async function uploadCommunityPhoto(userId: string, file: File, kind: "post" | "dm" = "post") {
  const blob = await compressImage(file, 1280, 0.75);
  const path = `${userId}/${kind}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase().storage.from("communaute").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return path;
}

const cache = new Map<string, { url: string; until: number }>();
/** URLs signées (valables 1 h) des photos privées de la communauté, avec cache. */
export function useSignedPhotos(paths: string[]) {
  const key = paths.join("|");
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    const list = key ? key.split("|") : [];
    const missing = list.filter((p) => !(cache.get(p)?.until ?? 0) || cache.get(p)!.until < Date.now());
    const done = () => alive && setUrls(Object.fromEntries(list.filter((p) => cache.has(p)).map((p) => [p, cache.get(p)!.url])));
    if (missing.length === 0) { done(); return; }
    supabase().storage.from("communaute").createSignedUrls(missing, 3600).then(({ data }) => {
      for (const d of data ?? []) if (d.signedUrl && d.path) cache.set(d.path, { url: d.signedUrl, until: Date.now() + 3500_000 });
      done();
    });
    return () => { alive = false; };
  }, [key]);
  return urls;
}
