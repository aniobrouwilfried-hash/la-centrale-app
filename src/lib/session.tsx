"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "./supabase";

export type Role = "admin" | "dispatch" | "support" | "finance" | "vendeur" | "livreur";
export type Profile = { id: string; role: Role; full_name: string; phone: string; active: boolean };

export const STAFF_ROLES: Role[] = ["admin", "dispatch", "support", "finance"];

export function homeFor(role: Role): string {
  if (role === "livreur") return "/livreur";
  if (role === "vendeur") return "/vendeur";
  return "/admin";
}

/**
 * Charge la session et le profil. Si `allowed` est fourni, redirige vers la connexion
 * (ou l'espace adapté) quand l'utilisateur n'a pas le bon rôle.
 */
export function useProfile(allowed?: Role[]) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const sb = supabase();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      setLoading(false);
      if (allowed) router.replace("/connexion");
      return;
    }
    const { data } = await sb.from("profiles").select("*").eq("id", session.user.id).single();
    const p = data as Profile | null;
    setProfile(p);
    setLoading(false);
    if (allowed && p && !allowed.includes(p.role)) router.replace(homeFor(p.role));
    if (allowed && p && !p.active) {
      await sb.auth.signOut();
      router.replace("/connexion?desactive=1");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  const signOut = useCallback(async () => {
    // « local » : ne déconnecte que cet appareil, pas les autres.
    try { await supabase().auth.signOut({ scope: "local" }); } catch { /* hors ligne : la session locale est effacée ci-dessous */ }
    for (const k of Object.keys(localStorage)) if (/^sb-.+-auth-token/.test(k)) localStorage.removeItem(k);
    // Rechargement complet : Next.js garde en mémoire les pages déjà visitées (formulaire de connexion,
    // données du compte précédent). On repart d'une page neuve.
    window.location.replace("/connexion");
  }, []);

  return { profile, loading, signOut, reload: load };
}

/** Recharge périodiquement une fonction (missions, file de commandes). */
export function usePolling(fn: () => void, ms: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(fn, ms);
    const onFocus = () => fn();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [fn, ms, enabled]);
}
