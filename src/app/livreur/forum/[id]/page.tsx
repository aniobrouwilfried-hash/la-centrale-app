"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Loading, Page, Textarea, TopBar } from "@/components/ui";
import { authorName, type Post } from "@/lib/forum";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";

export default function Topic() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile(["livreur"]);
  const [topic, setTopic] = useState<Post | null>(null);
  const [replies, setReplies] = useState<Post[]>([]);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data: t }, { data: r }] = await Promise.all([
      sb.from("forum_posts").select("*, profiles(full_name, role)").eq("id", id).single(),
      sb.from("forum_posts").select("*, profiles(full_name, role)").eq("parent_id", id).eq("hidden", false).order("created_at"),
    ]);
    setTopic(t as Post); setReplies((r as Post[]) ?? []);
  }, [id]);
  useEffect(() => { if (profile) load(); }, [profile, load]);

  async function reply() {
    setBusy(true); setError("");
    const { error } = await supabase().rpc("forum_post", { p_body: body, p_parent: id });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setBody(""); load();
  }
  async function report(postId: string) {
    if (!reason.trim()) return setError("Indiquez la raison du signalement.");
    const { error } = await supabase().rpc("forum_report", { p_post: postId, p_reason: reason });
    if (error) return setError(errMsg(error));
    setReporting(null); setReason("");
    setOk("Merci, l'équipe va examiner ce message.");
  }

  const item = (p: Post) => (
    <Card key={p.id} className="space-y-1">
      <div className="flex items-center justify-between text-xs text-neutral-500">
        <span className="font-semibold text-neutral-800">{authorName(p)}</span><span>{dateTime(p.created_at)}</span>
      </div>
      <p className="whitespace-pre-line">{p.hidden ? <i className="text-neutral-500">Message masqué par la modération.</i> : p.body}</p>
      {p.author_id !== profile?.id && !p.hidden && reporting !== p.id && <button onClick={() => { setReporting(p.id); setReason(""); }} className="text-xs text-neutral-500 underline">Signaler</button>}
      {reporting === p.id && (
        <div className="flex gap-2 pt-1">
          <input className="flex-1 rounded-lg border border-neutral-300 px-2 py-1 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Raison du signalement" aria-label="Raison du signalement" />
          <button onClick={() => report(p.id)} className="rounded-lg bg-brand px-3 text-sm font-semibold text-white">Envoyer</button>
          <button onClick={() => setReporting(null)} className="text-sm text-neutral-500">Annuler</button>
        </div>
      )}
    </Card>
  );

  return (
    <>
      <TopBar back="/livreur/forum" title="Discussion" />
      <Page>
        {!topic ? <Loading /> : item(topic)}
        <div className="space-y-2 pl-4">{replies.map(item)}</div>
        <Alert>{error}</Alert><Alert tone="good">{ok}</Alert>
        {topic && !topic.hidden && (
          <Card className="space-y-2">
            <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Votre réponse…" maxLength={2000} />
            <Button className="w-full" busy={busy} disabled={!body.trim()} onClick={reply}>Répondre</Button>
          </Card>
        )}
      </Page>
    </>
  );
}
