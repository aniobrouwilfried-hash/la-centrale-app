"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Page, Pill, Textarea, TopBar } from "@/components/ui";
import { authorName, type Post } from "@/lib/forum";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";

export default function Forum() {
  const { profile } = useProfile(["livreur"]);
  const [topics, setTopics] = useState<Post[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const sb = supabase();
    const { data, error } = await sb.from("forum_posts").select("*, profiles(full_name, role)").is("parent_id", null).eq("hidden", false)
      .order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(100);
    if (error) return setError(errMsg(error));
    const t = (data as Post[]) ?? [];
    setTopics(t);
    if (t.length) {
      const { data: r } = await sb.from("forum_posts").select("parent_id").in("parent_id", t.map((x) => x.id)).eq("hidden", false);
      const c: Record<string, number> = {};
      for (const x of (r as { parent_id: string }[]) ?? []) c[x.parent_id] = (c[x.parent_id] ?? 0) + 1;
      setCounts(c);
    }
  }, []);
  useEffect(() => { if (profile) load(); }, [profile, load]);
  usePolling(load, 30000, !!profile);

  async function post() {
    setBusy(true); setError("");
    const { error } = await supabase().rpc("forum_post", { p_body: body, p_parent: null });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setBody(""); load();
  }

  return (
    <>
      <TopBar back="/livreur" title="Forum des livreurs" />
      <Page>
        <Card className="space-y-3">
          <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Une info, une question, une alerte (travaux, contrôle, zone dangereuse)…" maxLength={2000} />
          <Alert>{error}</Alert>
          <Button className="w-full" busy={busy} disabled={!body.trim()} onClick={post}>Publier</Button>
          <p className="text-xs text-neutral-500">Restez courtois. Pas de données de clients (noms, numéros, adresses). Les messages abusifs sont masqués.</p>
        </Card>
        {topics === null ? null : topics.length === 0 ? <Empty>Aucun message pour l&apos;instant. Lancez la discussion !</Empty> : topics.map((t) => (
          <Link key={t.id} href={`/livreur/forum/${t.id}`} className="block">
            <Card className={`space-y-1 ${t.pinned ? "ring-2 ring-accent" : ""}`}>
              <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                <span className="font-semibold text-neutral-800">{authorName(t)}</span>
                <span>{dateTime(t.created_at)}</span>
              </div>
              {t.pinned && <Pill tone="warn">Annonce</Pill>}
              <p className="line-clamp-4 whitespace-pre-line">{t.body}</p>
              <p className="text-xs text-brand">{counts[t.id] ?? 0} réponse{(counts[t.id] ?? 0) > 1 ? "s" : ""}</p>
            </Card>
          </Link>
        ))}
      </Page>
    </>
  );
}
