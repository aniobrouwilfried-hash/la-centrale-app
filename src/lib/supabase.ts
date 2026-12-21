"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/** Client Supabase unique côté navigateur. Les règles d'accès sont appliquées par la base (RLS + fonctions). */
export function supabase(): SupabaseClient {
  if (!client) {
    // Accepte aussi l'URL de l'API REST (https://xxx.supabase.co/rest/v1/) : on ne garde que la racine du projet.
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Configuration Supabase manquante (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY)");
    client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  }
  return client;
}

/** Message d'erreur lisible à partir d'une erreur Supabase / Postgres. */
export function errMsg(e: unknown): string {
  if (!e) return "";
  if (typeof e === "string") return e;
  const m = (e as { message?: string }).message ?? String(e);
  if (m.includes("Invalid login credentials")) return "Numéro ou mot de passe incorrect.";
  if (m.includes("User already registered")) return "Ce numéro est déjà inscrit. Connectez-vous.";
  if (m.includes("Password should be")) return "Le mot de passe doit contenir au moins 6 caractères.";
  return m;
}

export function publicPhotoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase().storage.from("photos").getPublicUrl(path).data.publicUrl;
}
