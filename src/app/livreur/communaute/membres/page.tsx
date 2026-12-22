"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loading, Page, TopBar } from "@/components/ui";
import { Avatar, CommunityNav } from "@/components/community/parts";
import type { Member } from "@/lib/community";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";
import { useZones } from "@/lib/zones";

type Row = Member & { i_follow: boolean };

export default function Membres() {
  const { profile } = useProfile(["livreur"]);
  const zones = useZones();
  const [q, setQ] = useState("");
  const [zone, setZone] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase().rpc("community_directory", { p_search: q.trim(), p_zone: zone });
    setRows((data as Row[]) ?? []);
  }, [q, zone]);
  useEffect(() => {
    if (!profile) return;
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [profile, load]);

  async function follow(r: Row) {
    setRows((rows ?? []).map((x) => (x.id === r.id ? { ...x, i_follow: !x.i_follow } : x)));
    await supabase().rpc("community_follow", { p_user: r.id, p_on: !r.i_follow });
  }

  return (
    <>
      <TopBar back="/livreur/communaute" title="Membres" />
      <Page>
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un nom ou un badge" className="min-w-0 flex-1 rounded-xl border border-neutral-300 px-3 py-2.5" />
          <select value={zone} onChange={(e) => setZone(e.target.value)} className="w-32 shrink-0 rounded-xl border border-neutral-300 px-2 text-sm">
            <option value="">Toutes zones</option>
            {zones.map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}
          </select>
        </div>
        {rows === null ? <Loading /> : rows.length === 0 ? <p className="py-6 text-center text-sm text-neutral-600">Aucun membre trouvé.</p> : (
          <div className="divide-y divide-black/5 rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center gap-3 p-3">
                <Link href={`/livreur/communaute/profil/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar m={r} size={44} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{r.name}</span>
                    <span className="block text-xs text-neutral-500">{r.badge} · {r.zone}</span>
                  </span>
                </Link>
                <button onClick={() => follow(r)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${r.i_follow ? "bg-neutral-100 text-neutral-700" : "bg-brand text-white"}`}>
                  {r.i_follow ? "✓ Contact" : "+ Ajouter"}
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="text-center text-xs text-neutral-500">Seuls les livreurs vérifiés apparaissent ici. Vous pouvez vous retirer de l&apos;annuaire depuis votre profil.</p>
      </Page>
      <CommunityNav />
    </>
  );
}
