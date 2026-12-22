"use client";
import Link from "next/link";
import { useState } from "react";
import { Avatar, MemberName } from "./parts";
import { CATEGORIES, REACTIONS, timeAgo, useSignedPhotos, type CPost, type Reaction } from "@/lib/community";
import { errMsg, supabase } from "@/lib/supabase";

type Props = {
  post: CPost; onChange: () => void; full?: boolean; isComment?: boolean;
  best?: boolean; canChooseBest?: boolean; parentId?: string;
};

export function PostCard({ post, onChange, full, isComment, best, canChooseBest, parentId }: Props) {
  const cat = CATEGORIES[post.category];
  const urls = useSignedPhotos(post.photos);
  const [menu, setMenu] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(post.body);
  const [mine, setMine] = useState<Reaction[]>(post.my_reactions);
  const [counts, setCounts] = useState(post.reactions);
  const [now] = useState(() => Date.now());
  const expired = post.expires_at && new Date(post.expires_at).getTime() < now;
  const kinds: Reaction[] = post.category === "alerte" && !isComment ? ["confirme", "merci"] : ["utile", "bravo", "merci"];

  async function react(k: Reaction) {
    const on = !mine.includes(k);
    setMine(on ? [...mine, k] : mine.filter((x) => x !== k));
    setCounts({ ...counts, [k]: Math.max(0, (counts[k] ?? 0) + (on ? 1 : -1)) });
    const { error } = await supabase().rpc("community_react", { p_post: post.id, p_kind: k });
    if (error) { setError(errMsg(error)); onChange(); }
  }
  async function act(fn: string, args: object, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setMenu(false);
    const { error } = await supabase().rpc(fn, args);
    if (error) return setError(errMsg(error));
    onChange();
  }
  async function report() {
    const reason = window.prompt("Pourquoi signalez-vous ce message ? (insulte, arnaque, faux, autre…)");
    if (!reason) return;
    await act("community_report", { p_post: post.id, p_reason: reason });
    setError("Merci, l'équipe va regarder. Après 3 signalements, le message est masqué automatiquement.");
  }

  const body = (
    <p className={`whitespace-pre-wrap break-words ${full || isComment ? "" : "line-clamp-6"}`}>{post.body}</p>
  );

  return (
    <article className={`${isComment ? "" : "rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5"} ${post.pinned && !isComment ? "ring-2 ring-accent/60" : ""} ${best ? "rounded-2xl bg-green-50 p-3 ring-1 ring-green-300" : ""}`}>
      <header className="flex items-start gap-3">
        <Avatar m={post.author} size={isComment ? 32 : 42} />
        <div className="min-w-0 flex-1 text-sm">
          <MemberName m={post.author} />
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
            <span>{timeAgo(post.created_at)}{post.edited_at ? " · modifié" : ""}</span>
            {!isComment && <span className={`rounded-full px-2 py-0.5 font-medium ${cat.color}`}>{cat.emoji} {cat.label}</span>}
            {post.zone && <span>📍 {post.zone}</span>}
            {post.pinned && !isComment && <span className="font-semibold text-accent">📌 Épinglé</span>}
            {post.category === "alerte" && !isComment && post.expires_at && <span>{expired ? "Expirée" : `jusqu'à ${new Date(post.expires_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}</span>}
          </div>
        </div>
        <div className="relative">
          <button aria-label="Options" onClick={() => setMenu(!menu)} className="rounded-full px-2 text-lg text-neutral-500">⋯</button>
          {menu && (
            <div className="absolute right-0 z-10 w-48 overflow-hidden rounded-xl bg-white text-sm shadow-lg ring-1 ring-black/10">
              {post.mine && new Date(post.created_at).getTime() > now - 86400_000 && <button className="block w-full px-3 py-2 text-left hover:bg-neutral-50" onClick={() => { setEditing(true); setMenu(false); }}>Modifier</button>}
              {post.mine && <button className="block w-full px-3 py-2 text-left text-red-700 hover:bg-neutral-50" onClick={() => act("community_delete", { p_post: post.id }, "Supprimer ce message ?")}>Supprimer</button>}
              {!post.mine && <button className="block w-full px-3 py-2 text-left hover:bg-neutral-50" onClick={report}>Signaler</button>}
              {!post.mine && !post.author.staff && <Link className="block px-3 py-2 hover:bg-neutral-50" href={`/livreur/messages/${post.author.id}`}>Message privé</Link>}
              {!post.mine && !post.author.staff && <button className="block w-full px-3 py-2 text-left text-red-700 hover:bg-neutral-50" onClick={() => act("community_block", { p_user: post.author.id, p_on: true }, `Bloquer ${post.author.name} ? Vous ne verrez plus ses messages et il ne pourra plus vous écrire.`)}>Bloquer ce membre</button>}
            </div>
          )}
        </div>
      </header>

      <div className={`mt-2 text-[15px] leading-relaxed ${isComment ? "pl-11" : ""}`}>
        {post.hidden && <p className="mb-1 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900">Masqué : {post.hidden_reason || "en attente de l'équipe"}. Vous seul le voyez.</p>}
        {editing ? (
          <div className="space-y-2">
            <textarea className="w-full rounded-xl border border-neutral-300 p-2" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex gap-2 text-sm">
              <button className="rounded-lg bg-brand px-3 py-1.5 font-semibold text-white" onClick={async () => { await act("community_edit", { p_post: post.id, p_body: text }); setEditing(false); }}>Enregistrer</button>
              <button className="px-3 py-1.5" onClick={() => setEditing(false)}>Annuler</button>
            </div>
          </div>
        ) : full || isComment ? body : <Link href={`/livreur/communaute/${post.id}`}>{body}</Link>}

        {post.photos.length > 0 && (
          <div className={`mt-2 grid gap-1 overflow-hidden rounded-xl ${post.photos.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
            {post.photos.map((p) => urls[p]
              // eslint-disable-next-line @next/next/no-img-element
              ? <img key={p} src={urls[p]} alt="" loading="lazy" onClick={() => setZoom(urls[p])} className={`w-full cursor-zoom-in object-cover ${post.photos.length === 1 ? "max-h-96" : "aspect-square"}`} />
              : <div key={p} className="aspect-square animate-pulse bg-neutral-100" />)}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {kinds.map((k) => (
            <button key={k} onClick={() => react(k)} disabled={post.mine}
              className={`rounded-full px-2.5 py-1 text-xs ring-1 transition ${mine.includes(k) ? "bg-brand-light font-semibold text-brand-dark ring-brand/40" : "bg-white text-neutral-700 ring-black/10"} ${post.mine ? "opacity-70" : "active:scale-95"}`}>
              {REACTIONS[k].emoji} {REACTIONS[k].label}{(counts[k] ?? 0) > 0 ? ` · ${counts[k]}` : ""}
            </button>
          ))}
          {!isComment && !full && (
            <Link href={`/livreur/communaute/${post.id}`} className="ml-auto text-xs font-semibold text-brand">
              💬 {post.comments > 0 ? `${post.comments} commentaire${post.comments > 1 ? "s" : ""}` : "Commenter"}
            </Link>
          )}
          {best && <span className="ml-auto text-xs font-bold text-green-800">🏅 Meilleure réponse</span>}
          {canChooseBest && parentId && !post.mine && (
            <button onClick={() => act("community_best_answer", { p_post: parentId, p_comment: post.id })} className="ml-auto text-xs text-green-800 underline">
              {best ? "Retirer" : "Meilleure réponse"}
            </button>
          )}
        </div>
        {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      </div>

      {zoom && (
        <div onClick={() => setZoom(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </article>
  );
}
