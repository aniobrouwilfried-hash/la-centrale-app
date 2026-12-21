"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Tabs } from "@/components/AdminShell";
import { Alert, Button, Card, Pill, Textarea } from "@/components/ui";
import { authorName, type Post } from "@/lib/forum";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";

type Report = { id: number; post_id: string; reason: string; created_at: string };

export default function ForumAdmin() {
  const [tab, setTab] = useState<"signales" | "tous">("signales");
  const [posts, setPosts] = useState<Post[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [annonce, setAnnonce] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: p }, { data: r }] = await Promise.all([
      sb.from("forum_posts").select("*, profiles(full_name, role)").order("created_at", { ascending: false }).limit(300),
      sb.from("forum_reports").select("*").order("created_at", { ascending: false }),
    ]);
    setPosts((p as Post[]) ?? []); setReports((r as Report[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function moderate(p: Post, hidden: boolean, pinned: boolean) {
    setError(""); setOk("");
    const { error } = await supabase().rpc("staff_moderate", { p_post: p.id, p_hidden: hidden, p_pinned: pinned, p_reason: hidden ? "Modération" : "" });
    if (error) return setError(errMsg(error));
    load();
  }
  async function publish() {
    setError(""); setOk("");
    const sb = supabase();
    const { data, error } = await sb.rpc("forum_post", { p_body: annonce, p_parent: null });
    if (error) return setError(errMsg(error));
    await sb.rpc("staff_moderate", { p_post: data, p_hidden: false, p_pinned: true, p_reason: "" });
    setAnnonce(""); setOk("Annonce publiée et épinglée."); load();
  }

  const reported = new Set(reports.map((r) => r.post_id));
  const shown = tab === "signales" ? posts.filter((p) => reported.has(p.id)) : posts;

  return (
    <AdminShell title="Forum des livreurs" actions={<Tabs value={tab} onChange={setTab} options={[["signales", `Signalés (${reported.size})`], ["tous", "Tous les messages"]]} />}>
      {() => (
        <>
          <Card className="space-y-2">
            <p className="font-semibold">Publier une annonce épinglée</p>
            <Textarea rows={2} value={annonce} onChange={(e) => setAnnonce(e.target.value)} placeholder="Information pour tous les livreurs…" />
            <Button disabled={!annonce.trim()} onClick={publish}>Publier</Button>
          </Card>
          <Alert>{error}</Alert><Alert tone="good">{ok}</Alert>
          {shown.map((p) => (
            <Card key={p.id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                <span><b className="text-neutral-800">{authorName(p)}</b> · {dateTime(p.created_at)} {p.parent_id ? "· réponse" : "· sujet"}</span>
                <span className="space-x-1">{p.pinned && <Pill tone="warn">Épinglé</Pill>}{p.hidden && <Pill tone="bad">Masqué</Pill>}</span>
              </div>
              <p className="whitespace-pre-line">{p.body}</p>
              {reports.filter((r) => r.post_id === p.id).map((r) => <p key={r.id} className="text-sm text-red-700">Signalement : {r.reason}</p>)}
              <div className="flex gap-2">
                <Button variant={p.hidden ? "secondary" : "danger"} className="min-h-0 py-1.5 text-sm" onClick={() => moderate(p, !p.hidden, p.pinned)}>{p.hidden ? "Rétablir" : "Masquer"}</Button>
                {!p.parent_id && <Button variant="secondary" className="min-h-0 py-1.5 text-sm" onClick={() => moderate(p, p.hidden, !p.pinned)}>{p.pinned ? "Désépingler" : "Épingler"}</Button>}
              </div>
            </Card>
          ))}
        </>
      )}
    </AdminShell>
  );
}
