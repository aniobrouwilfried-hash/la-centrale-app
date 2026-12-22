"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Loading, Page, TopBar } from "@/components/ui";
import { Composer } from "@/components/community/Composer";
import { PostCard } from "@/components/community/PostCard";
import { CommunityNav } from "@/components/community/parts";
import type { CPost } from "@/lib/community";
import { errMsg, supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";

export default function Thread() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile(["livreur"]);
  const [data, setData] = useState<{ post: CPost; comments: CPost[] } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc("community_thread", { p_post: id });
    if (error) return setError(errMsg(error));
    setData(data as { post: CPost; comments: CPost[] });
  }, [id]);
  useEffect(() => { if (profile) load(); }, [profile, load]);
  usePolling(load, 30000, !!profile);

  if (!profile) return <><TopBar back="/livreur/communaute" title="Publication" /><Loading /></>;
  return (
    <>
      <TopBar back="/livreur/communaute" title="Publication" />
      <Page>
        <Alert>{error}</Alert>
        {data ? (
          <>
            <PostCard key={data.post.id + JSON.stringify(data.post.reactions)} post={data.post} onChange={load} full />
            <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
              <h2 className="text-sm font-bold">{data.comments.length} réponse{data.comments.length > 1 ? "s" : ""}</h2>
              {data.post.category === "entraide" && data.post.mine && data.comments.length > 0 && !data.post.best_answer_id && (
                <p className="text-xs text-green-800">Une réponse vous a aidé ? Choisissez-la comme meilleure réponse : son auteur gagne des points d&apos;entraide.</p>
              )}
              {data.comments.map((c) => (
                <PostCard key={c.id + JSON.stringify(c.reactions)} post={c} onChange={load} isComment best={c.id === data.post.best_answer_id}
                  canChooseBest={data.post.category === "entraide" && data.post.mine} parentId={data.post.id} />
              ))}
              <Composer userId={profile.id} parentId={data.post.id} onDone={load} placeholder="Votre réponse…" />
            </section>
          </>
        ) : !error && <Loading />}
      </Page>
      <CommunityNav />
    </>
  );
}
