"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Loading, Page, TopBar } from "@/components/ui";
import { Avatar, CommunityNav } from "@/components/community/parts";
import { PostCard } from "@/components/community/PostCard";
import { displayName, type CPost, type Member } from "@/lib/community";
import { errMsg, supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";

type Prof = Member & {
  me: boolean; bio: string; vehicle: string; show_in_directory: boolean; member_since: string; level: string | null;
  deliveries: number; modules: number; posts: number; helpful: number; best_answers: number; followers: number; following: number;
  i_follow: boolean; i_blocked: boolean; blocked_me: boolean;
};
const VEHICLE: Record<string, string> = { moto: "🏍️ Moto", voiture: "🚗 Voiture", tricycle: "🛺 Tricycle", velo: "🚲 Vélo", a_pied: "🚶 À pied" };
const LEVEL: Record<string, string> = { Bronze: "🥉 Bronze", Argent: "🥈 Argent", Or: "🥇 Or", Platine: "💎 Platine" };

export default function Profil() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile(["livreur"]);
  const [p, setP] = useState<Prof | null>(null);
  const [posts, setPosts] = useState<CPost[]>([]);
  const [edit, setEdit] = useState(false);
  const [bio, setBio] = useState("");
  const [show, setShow] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const uid = id === "moi" ? null : id;

  const load = useCallback(async () => {
    const sb = supabase();
    const { data, error } = await sb.rpc("community_profile", { p_user: uid });
    if (error) return setError(errMsg(error));
    const pr = data as Prof;
    setP(pr); setBio(pr.bio); setShow(pr.show_in_directory);
    if (pr.me) {
      const { data: f } = await sb.rpc("community_feed", { p_filter: "moi", p_category: null, p_before: null, p_limit: 10 });
      setPosts((f as CPost[]) ?? []);
    } else setPosts([]);
  }, [uid]);
  useEffect(() => { if (profile) load(); }, [profile, load]);

  async function rpc(fn: string, args: object) {
    setBusy(true); setError("");
    const { error } = await supabase().rpc(fn, args);
    setBusy(false);
    if (error) return setError(errMsg(error));
    setEdit(false); load();
  }

  if (!profile || !p) return <><TopBar back="/livreur/communaute" title="Profil" /><Page><Alert>{error}</Alert>{!error && <Loading />}</Page></>;
  const stats: [string, number | string][] = [["Livraisons", p.deliveries], ["Modules", `${p.modules}/5`], ["Publications", p.posts], ["Merci reçus", p.helpful], ["Meilleures réponses", p.best_answers], ["Contacts", p.followers]];

  return (
    <>
      <TopBar back="/livreur/communaute" title={p.me ? "Mon profil" : "Profil"} />
      <Page>
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
          <div className="h-20 bg-gradient-to-r from-brand to-brand-dark" />
          <div className="-mt-10 space-y-2 px-4 pb-4">
            <Avatar m={p} size={80} />
            <div>
              <p className="text-xl font-bold">{displayName(p)}</p>
              <p className="text-sm text-neutral-600">{p.badge} · {p.zone}</p>
              <p className="mt-1 flex flex-wrap gap-2 text-xs">
                {p.level && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">{LEVEL[p.level] ?? p.level}</span>}
                {VEHICLE[p.vehicle] && <span className="rounded-full bg-neutral-100 px-2 py-0.5">{VEHICLE[p.vehicle]}</span>}
                <span className="rounded-full bg-brand-light px-2 py-0.5 text-brand-dark">✔ Livreur vérifié</span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5">Membre depuis {new Date(p.member_since).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</span>
              </p>
            </div>
            {edit ? (
              <div className="space-y-2">
                <textarea value={bio} maxLength={280} rows={3} onChange={(e) => setBio(e.target.value)} placeholder="Présentez-vous : votre expérience, vos quartiers préférés, ce que vous aimez dans le métier…" className="w-full rounded-xl border border-neutral-300 p-2 text-sm" />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4" /> Apparaître dans l&apos;annuaire des membres</label>
                <div className="flex gap-2">
                  <Button busy={busy} onClick={() => rpc("community_update_me", { p_bio: bio, p_show: show })}>Enregistrer</Button>
                  <Button variant="secondary" onClick={() => setEdit(false)}>Annuler</Button>
                </div>
              </div>
            ) : p.bio ? <p className="whitespace-pre-wrap text-sm">{p.bio}</p> : p.me && <p className="text-sm text-neutral-500">Ajoutez une présentation pour que les autres vous connaissent.</p>}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {stats.map(([l, v]) => (
            <div key={l} className="rounded-xl bg-white p-3 text-center shadow-sm ring-1 ring-black/5">
              <p className="text-lg font-bold text-brand">{v}</p><p className="text-[11px] text-neutral-600">{l}</p>
            </div>
          ))}
        </div>

        <Alert>{error}</Alert>
        {p.me ? (
          !edit && <Button variant="secondary" className="w-full" onClick={() => setEdit(true)}>Modifier ma présentation</Button>
        ) : p.i_blocked ? (
          <Button variant="secondary" className="w-full" busy={busy} onClick={() => rpc("community_block", { p_user: p.id, p_on: false })}>Débloquer ce membre</Button>
        ) : !p.blocked_me && (
          <div className="grid grid-cols-2 gap-2">
            <Button busy={busy} variant={p.i_follow ? "secondary" : "primary"} onClick={() => rpc("community_follow", { p_user: p.id, p_on: !p.i_follow })}>{p.i_follow ? "✓ Dans mes contacts" : "+ Ajouter aux contacts"}</Button>
            <Link href={`/livreur/messages/${p.id}`} className="flex min-h-12 items-center justify-center rounded-xl bg-accent px-4 font-semibold text-white">✉️ Message</Link>
            <button className="col-span-2 text-xs text-red-700 underline" onClick={() => window.confirm(`Bloquer ${p.name} ?`) && rpc("community_block", { p_user: p.id, p_on: true })}>Bloquer ce membre</button>
          </div>
        )}

        {p.me && posts.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-bold">Mes dernières publications</h2>
            {posts.map((x) => <PostCard key={x.id} post={x} onChange={load} />)}
          </section>
        )}
      </Page>
      <CommunityNav />
    </>
  );
}
