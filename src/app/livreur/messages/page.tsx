"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loading, Page, TopBar } from "@/components/ui";
import { Avatar, CommunityNav } from "@/components/community/parts";
import { displayName, timeAgo, type Member } from "@/lib/community";
import { supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";

type Conv = Member & { last: string; last_at: string; last_mine: boolean; unread: number };

export default function Messages() {
  const { profile } = useProfile(["livreur"]);
  const [rows, setRows] = useState<Conv[] | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase().rpc("dm_conversations");
    setRows((data as Conv[]) ?? []);
  }, []);
  useEffect(() => { if (profile) load(); }, [profile, load]);
  usePolling(load, 20000, !!profile);

  return (
    <>
      <TopBar back="/livreur/communaute" title="Messages" />
      <Page>
        {rows === null ? <Loading /> : rows.length === 0 ? (
          <div className="rounded-2xl bg-white p-6 text-center text-sm text-neutral-600 ring-1 ring-black/5">
            Aucune conversation. Ouvrez le profil d&apos;un membre et appuyez sur « Message ».
            <Link href="/livreur/communaute/membres" className="mt-3 block font-semibold text-brand">Voir les membres</Link>
          </div>
        ) : (
          <div className="divide-y divide-black/5 rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
            {rows.map((c) => (
              <Link key={c.id} href={`/livreur/messages/${c.id}`} className="flex items-center gap-3 p-3">
                <Avatar m={c} size={46} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className={`truncate ${c.unread ? "font-bold" : "font-semibold"}`}>{displayName(c)}</span>
                    <span className="shrink-0 text-xs text-neutral-500">{timeAgo(c.last_at)}</span>
                  </span>
                  <span className={`block truncate text-sm ${c.unread ? "font-semibold text-neutral-900" : "text-neutral-600"}`}>{c.last_mine ? "Vous : " : ""}{c.last || "📷 Photo"}</span>
                </span>
                {c.unread > 0 && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-white">{c.unread}</span>}
              </Link>
            ))}
          </div>
        )}
        <p className="text-center text-xs text-neutral-500">🔒 Vos messages ne sont lus que par vous et votre correspondant. L&apos;équipe ne voit un message que si vous le signalez.</p>
      </Page>
      <CommunityNav />
    </>
  );
}
