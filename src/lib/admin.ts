"use client";
import { supabase } from "./supabase";

export type LivreurRow = {
  id: string; badge_code: string; status: string; zone: string; available: boolean; vehicle_type: string; capacity: number;
  photo_path: string | null; id_doc_path: string | null; id_back_path: string | null; license_path: string | null;
  commune: string; quartier: string; home_status: import("./labels").HomeStatus; decision_note: string; plate: string; emergency_contact: string; created_at: string; verified_at: string | null;
  profiles: { full_name: string; phone: string } | null;
};

/** Livreurs vérifiés avec leur charge actuelle (missions non terminées). */
export async function loadDispatchable() {
  const sb = supabase();
  const [{ data: l }, { data: active }] = await Promise.all([
    sb.from("livreurs").select("*, profiles!livreurs_id_fkey(full_name, phone)").eq("status", "verifie"),
    sb.from("orders").select("livreur_id").in("status", ["affectee", "acceptee", "collectee", "echec"]),
  ]);
  const load: Record<string, number> = {};
  for (const r of (active as { livreur_id: string }[]) ?? []) load[r.livreur_id] = (load[r.livreur_id] ?? 0) + 1;
  return ((l as LivreurRow[]) ?? []).map((x) => ({ ...x, load: load[x.id] ?? 0 }));
}

/** Ordre de proposition : en service, même zone, moins chargé. */
export function rankFor(zone: string, list: (LivreurRow & { load: number })[]) {
  return [...list].sort((a, b) =>
    Number(b.available) - Number(a.available) ||
    Number(b.zone === zone) - Number(a.zone === zone) ||
    a.load - b.load);
}
