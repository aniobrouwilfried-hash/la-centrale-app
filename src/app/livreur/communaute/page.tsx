"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert, Loading, Page, TopBar } from "@/components/ui";
import { Composer } from "@/components/community/Composer";
import { PostCard } from "@/components/community/PostCard";
import { Avatar, CommunityNav } from "@/components/community/parts";
import { CATEGORIES, type Category, type CPost, type Member } from "@/lib/community";
import { errMsg, supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";

type Filter = "tout" | "zone" | "contacts" | "moi";
const FILTERS: [Filter, string][] = [["tout", "Tout"], ["zone", "Ma zone"], ["contacts", "Mes contacts"], ["moi", "Mes posts"]];

export default function Communaute() {
  const { profile, loading } = useProfile(["livreur"]);
  const [zone, setZone] = useState("");
  const [filter, setFilter] = useState<Filter>("tout");
  const [cat, setCat] = useState<Category | null>(null);
  const [posts, setPosts] = useState<CPost[] | null>(null);
  const [more, setMore] = useState(true);
  const [top, setTop] = useState<(Member & { points: number })[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!profile) return;
    const { data, error } = await supabase().rpc("community_feed", { p_filter: filter, p_category: cat, p_before: null, p_limit: 20 });
    if (error) return setError(errMsg(error));
    setError(""); setPosts(data as CPost[]); setMore((data as CPost[]).length === 20);
  }, [profile, filter, cat]);
  useEffect(() => { load(); }, [load]);
  usePolling(load, 45000, !!profile);
  useEffect(() => {
    if (!profile) return;
    const sb = supabase();
    sb.from("livreurs").select("zone").eq("id", profile.id).single().then(({ data }) => setZone(data?.zone ?? ""));
    sb.rpc("community_top_helpers").then(({ data }) => setTop((data as (Member & { points: number })[]) ?? []));
  }, [profile]);

  async function loadMore() {
    if (!posts?.length) return;
    const { data } = await supabase().rpc("community_feed", { p_filter: filter, p_category: cat, p_before: posts[posts.length - 1].created_at, p_limit: 20 });
    const next = (data as CPost[]) ?? [];
    setPosts([...posts, ...next]); setMore(next.length === 20);
  }

  if (loading || !profile) return <><TopBar back="/livreur" title="Communauté" /><Loading /></>;
  const alerts = (posts ?? []).filter((p) => p.category === "alerte" && p.expires_at && new Date(p.expires_at) > new Date());

  return (
    <>
      <TopBar back="/livreur" title="Communauté" />
      <Page>
        {error && <Alert>{error.includes("réservée") ? "La communauté s'ouvre dès que votre dossier est vérifié." : error}</Alert>}
        {!cat && filter === "tout" && alerts.length > 0 && (
          <button onClick={() => setCat("alerte")} className="flex w-full items-center gap-2 rounded-2xl bg-red-600 px-4 py-3 text-left text-sm font-semibold text-white">
            ⚠️ {alerts.length} alerte{alerts.length > 1 ? "s" : ""} route en cours{alerts.some((a) => a.zone === zone) ? ` dont dans votre zone (${zone})` : ""} →
          </button>
        )}

        <Composer userId={profile.id} myZone={zone} onDone={load} />

        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {FILTERS.map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${filter === k ? "bg-brand font-semibold text-white" : "bg-white ring-1 ring-black/10"}`}>{l}</button>
          ))}
        </div>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <button onClick={() => setCat(null)} className={`shrink-0 rounded-full px-3 py-1 text-xs ${!cat ? "bg-neutral-800 text-white" : "bg-white ring-1 ring-black/10"}`}>Toutes rubriques</button>
          {(Object.keys(CATEGORIES) as Category[]).map((c) => (
            <button key={c} onClick={() => setCat(cat === c ? null : c)} className={`shrink-0 rounded-full px-3 py-1 text-xs ${cat === c ? "bg-neutral-800 text-white" : "bg-white ring-1 ring-black/10"}`}>{CATEGORIES[c].emoji} {CATEGORIES[c].label}</button>
          ))}
        </div>

        {top.length > 0 && filter === "tout" && !cat && (
          <div className="rounded-2xl bg-gradient-to-br from-brand to-brand-dark p-4 text-white">
            <p className="text-sm font-bold">🏆 Les plus utiles cette semaine</p>
            <div className="mt-2 flex gap-3 overflow-x-auto">
              {top.map((m, i) => (
                <Link key={m.id} href={`/livreur/communaute/profil/${m.id}`} className="flex w-16 shrink-0 flex-col items-center text-center text-xs">
                  <span className="relative"><Avatar m={m} size={44} />{i < 3 && <span className="absolute -bottom-1 -right-1 text-base">{["🥇", "🥈", "🥉"][i]}</span>}</span>
                  <span className="mt-1 line-clamp-1">{m.name.split(" ")[0]}</span>
                  <span className="opacity-80">{m.points} pts</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {posts === null ? <Loading /> : posts.length === 0 ? (
          <div className="rounded-2xl bg-white p-6 text-center text-sm text-neutral-600 ring-1 ring-black/5">
            {filter === "contacts" ? "Ajoutez des contacts depuis l'onglet Membres pour voir leurs publications ici." : "Rien pour l'instant. Lancez la conversation !"}
          </div>
        ) : (
          <div className="space-y-3">
            {posts.map((p) => <PostCard key={p.id + p.comments} post={p} onChange={load} />)}
            {more && <button onClick={loadMore} className="w-full rounded-xl py-3 text-sm font-semibold text-brand">Voir plus</button>}
          </div>
        )}
        <p className="text-center text-xs text-neutral-500"><Link href="/livreur/communaute/charte" className="underline">Charte de la communauté</Link></p>
      </Page>
      <CommunityNav />
    </>
  );
}
