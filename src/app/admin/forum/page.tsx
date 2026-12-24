"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Tabs } from "@/components/AdminShell";
import { Alert, Button, Card, Pill, Select, Textarea } from "@/components/ui";
import { authorName, type Post } from "@/lib/forum";
import { CATEGORIES, useSignedPhotos, type Category, type Member } from "@/lib/community";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";

type APost = Post & { category: Category; zone: string; photos: string[]; deleted: boolean };
type ReportedPost = { id: string; body: string; photos: string[]; author: Member; created_at: string; hidden: boolean; reports: number; reasons: string[]; parent_id: string | null };
type ReportedDm = { report_id: number; reason: string; at: string; body: string; photo: string | null; from: Member; to: Member };

function Photos({ paths }: { paths: string[] }) {
  const urls = useSignedPhotos(paths);
  if (!paths.length) return null;
  return <div className="flex gap-2">{paths.map((p) => urls[p] && (
    // eslint-disable-next-line @next/next/no-img-element
    <a key={p} href={urls[p]} target="_blank" rel="noreferrer"><img src={urls[p]} alt="" className="h-24 w-24 rounded-lg object-cover" /></a>
  ))}</div>;
}

export default function ForumAdmin() {
  const [tab, setTab] = useState<"signales" | "tous">("signales");
  const [posts, setPosts] = useState<APost[]>([]);
  const [rp, setRp] = useState<ReportedPost[]>([]);
  const [rd, setRd] = useState<ReportedDm[]>([]);
  const [annonce, setAnnonce] = useState("");
  const [pin, setPin] = useState("oui");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: p }, { data: r, error }] = await Promise.all([
      sb.from("forum_posts").select("*, profiles(full_name, role)").eq("deleted", false).order("created_at", { ascending: false }).limit(300),
      sb.rpc("staff_reports"),
    ]);
    if (error) setError(errMsg(error));
    setPosts((p as APost[]) ?? []);
    setRp((r?.posts as ReportedPost[]) ?? []); setRd((r?.messages as ReportedDm[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(fn: string, args: object, msg = "") {
    setError(""); setOk("");
    const { error } = await supabase().rpc(fn, args);
    if (error) return setError(errMsg(error));
    if (msg) setOk(msg);
    load();
  }
  async function publish() {
    setError(""); setOk("");
    const sb = supabase();
    const { data, error } = await sb.rpc("community_post", { p_body: annonce, p_category: "annonce", p_zone: "", p_photos: [], p_parent: null });
    if (error) return setError(errMsg(error));
    if (pin === "oui") await sb.rpc("staff_moderate", { p_post: data, p_hidden: false, p_pinned: true, p_reason: "" });
    setAnnonce(""); setOk("Annonce publiée et envoyée en notification aux livreurs."); load();
  }

  const n = rp.length + rd.length;
  return (
    <AdminShell title="Communauté des livreurs" actions={<Tabs value={tab} onChange={setTab} options={[["signales", `Signalements (${n})`], ["tous", "Toutes les publications"]]} />}>
      {() => (
        <>
          <Card className="space-y-2">
            <p className="font-semibold">📣 Publier une annonce officielle</p>
            <Textarea rows={3} value={annonce} onChange={(e) => setAnnonce(e.target.value)} placeholder="Information pour tous les livreurs (nouvelle zone, consigne, félicitations…)" />
            <div className="flex flex-wrap items-center gap-2">
              <Select value={pin} onChange={(e) => setPin(e.target.value)} className="w-auto"><option value="oui">Épingler en haut du fil</option><option value="non">Sans épingler</option></Select>
              <Button disabled={!annonce.trim()} onClick={publish}>Publier</Button>
            </div>
            <p className="text-xs text-neutral-500">Les livreurs voient « LA CENTRALE » comme auteur, jamais votre nom. Seul le back-office sait quel agent a publié. Ceux qui ont activé les notifications la reçoivent sur leur téléphone.</p>
          </Card>
          <Alert>{error}</Alert><Alert tone="good">{ok}</Alert>

          {tab === "signales" ? (
            <>
              {n === 0 && <Card><p className="text-sm text-neutral-600">Aucun signalement à traiter.</p></Card>}
              {rp.map((p) => (
                <Card key={p.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                    <span><b className="text-neutral-800">{p.author.name}</b> · {dateTime(p.created_at)} · {p.parent_id ? "commentaire" : "publication"}</span>
                    <span className="space-x-1"><Pill tone="bad">{p.reports} signalement{p.reports > 1 ? "s" : ""}</Pill>{p.hidden && <Pill tone="warn">Masqué</Pill>}</span>
                  </div>
                  <p className="whitespace-pre-line">{p.body}</p>
                  <Photos paths={p.photos} />
                  <p className="text-sm text-red-700">Motifs : {p.reasons.filter(Boolean).join(" · ") || "—"}</p>
                  <div className="flex gap-2">
                    <Button variant="danger" className="min-h-0 py-1.5 text-sm" onClick={() => run("staff_handle_report", { p_post: p.id, p_dm_report: null, p_hide: true }, "Publication masquée.")}>Masquer</Button>
                    <Button variant="secondary" className="min-h-0 py-1.5 text-sm" onClick={() => run("staff_handle_report", { p_post: p.id, p_dm_report: null, p_hide: false }, "Publication conservée.")}>Conserver</Button>
                  </div>
                </Card>
              ))}
              {rd.map((m) => (
                <Card key={m.report_id} className="space-y-2">
                  <div className="text-xs text-neutral-500">Message privé de <b className="text-neutral-800">{m.from.name}</b> ({m.from.badge}) à <b className="text-neutral-800">{m.to.name}</b> · signalé le {dateTime(m.at)}</div>
                  <p className="whitespace-pre-line">{m.body}</p>
                  {m.photo && <Photos paths={[m.photo]} />}
                  <p className="text-sm text-red-700">Motif : {m.reason || "—"}</p>
                  <p className="text-xs text-neutral-500">Si besoin, suspendez le livreur depuis la page Livreurs : il perd l&apos;accès à la communauté.</p>
                  <Button variant="secondary" className="min-h-0 py-1.5 text-sm" onClick={() => run("staff_handle_report", { p_post: null, p_dm_report: m.report_id, p_hide: false }, "Signalement traité.")}>Marquer comme traité</Button>
                </Card>
              ))}
            </>
          ) : posts.map((p) => (
            <Card key={p.id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                <span><b className="text-neutral-800">{authorName(p)}</b> · {dateTime(p.created_at)} · {p.parent_id ? "commentaire" : `${CATEGORIES[p.category]?.emoji ?? ""} ${CATEGORIES[p.category]?.label ?? ""}`}{p.zone ? ` · ${p.zone}` : ""}</span>
                <span className="space-x-1">{p.pinned && <Pill tone="warn">Épinglé</Pill>}{p.hidden && <Pill tone="bad">Masqué</Pill>}</span>
              </div>
              <p className="whitespace-pre-line">{p.body}</p>
              <Photos paths={p.photos ?? []} />
              <div className="flex gap-2">
                <Button variant={p.hidden ? "secondary" : "danger"} className="min-h-0 py-1.5 text-sm" onClick={() => run("staff_moderate", { p_post: p.id, p_hidden: !p.hidden, p_pinned: p.pinned, p_reason: p.hidden ? "" : "Masqué par l'équipe" })}>{p.hidden ? "Rétablir" : "Masquer"}</Button>
                {!p.parent_id && <Button variant="secondary" className="min-h-0 py-1.5 text-sm" onClick={() => run("staff_moderate", { p_post: p.id, p_hidden: p.hidden, p_pinned: !p.pinned, p_reason: "" })}>{p.pinned ? "Désépingler" : "Épingler"}</Button>}
                <Button variant="secondary" className="min-h-0 py-1.5 text-sm" onClick={() => window.confirm("Supprimer définitivement du fil ?") && run("community_delete", { p_post: p.id })}>Supprimer</Button>
              </div>
            </Card>
          ))}
        </>
      )}
    </AdminShell>
  );
}
