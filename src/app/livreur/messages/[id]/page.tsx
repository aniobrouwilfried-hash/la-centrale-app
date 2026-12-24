"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loading, TopBar } from "@/components/ui";
import { Avatar } from "@/components/community/parts";
import { displayName, uploadCommunityPhoto, useSignedPhotos, type Member } from "@/lib/community";
import { errMsg, supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";

type Msg = { id: string; mine: boolean; body: string; photo: string | null; created_at: string; read_at: string | null };
type Thread = { other: Member; messages: Msg[]; blocked: boolean; i_blocked: boolean };

export default function Conversation() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile(["livreur"]);
  const [t, setT] = useState<Thread | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const count = t?.messages.length ?? 0;
  const urls = useSignedPhotos((t?.messages ?? []).map((m) => m.photo).filter((p): p is string => !!p));

  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc("dm_thread", { p_other: id, p_before: null });
    if (error) return setError(errMsg(error));
    setT(data as Thread);
  }, [id]);
  useEffect(() => { if (profile) load(); }, [profile, load]);
  usePolling(load, 8000, !!profile);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [count]);

  async function send(photo?: File) {
    if (!profile || (!body.trim() && !photo)) return;
    setBusy(true); setError("");
    try {
      const path = photo ? await uploadCommunityPhoto(profile.id, photo, "dm") : null;
      const { error } = await supabase().rpc("dm_send", { p_to: id, p_body: photo ? "" : body, p_photo: path });
      if (error) throw error;
      if (!photo) setBody("");
      load();
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }
  async function report(m: Msg) {
    const reason = window.prompt("Pourquoi signalez-vous ce message ?");
    if (!reason) return;
    const { error } = await supabase().rpc("dm_report", { p_message: m.id, p_reason: reason });
    setError(error ? errMsg(error) : "Message signalé à l'équipe. Vous pouvez aussi bloquer ce membre depuis son profil.");
  }

  if (!profile || !t) return <><TopBar back="/livreur/messages" title="Message" />{error ? <p className="p-4 text-red-700">{error}</p> : <Loading />}</>;
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar back="/livreur/messages" title={displayName(t.other)} right={<Link href={`/livreur/communaute/profil/${t.other.id}`}><Avatar m={t.other} size={32} /></Link>} />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-2 px-4 py-4">
        {t.messages.length === 0 && <p className="py-8 text-center text-sm text-neutral-500">Dites bonjour à {(t.other.staff ? "LA CENTRALE" : t.other.name.split(" ")[0])} 👋<br />Restez courtois : les messages peuvent être signalés.</p>}
        {t.messages.map((m, i) => {
          const day = new Date(m.created_at).toDateString();
          const showDay = i === 0 || new Date(t.messages[i - 1].created_at).toDateString() !== day;
          return (
            <div key={m.id}>
              {showDay && <p className="my-2 text-center text-xs text-neutral-500">{new Date(m.created_at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</p>}
              <div className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
                <div onDoubleClick={() => !m.mine && report(m)} className={`max-w-[80%] rounded-2xl px-3 py-2 text-[15px] ${m.mine ? "rounded-br-sm bg-brand text-white" : "rounded-bl-sm bg-white ring-1 ring-black/5"}`}>
                  {m.photo && (urls[m.photo]
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <a href={urls[m.photo]} target="_blank" rel="noreferrer"><img src={urls[m.photo]} alt="" className="mb-1 max-h-64 rounded-xl" /></a>
                    : <div className="mb-1 h-40 w-40 animate-pulse rounded-xl bg-black/10" />)}
                  {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                  <p className={`mt-0.5 text-right text-[10px] ${m.mine ? "text-white/70" : "text-neutral-400"}`}>
                    {new Date(m.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}{m.mine && m.read_at ? " · lu" : ""}
                    {!m.mine && <button onClick={() => report(m)} className="ml-2 underline">signaler</button>}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </main>
      <div className="sticky bottom-0 border-t border-black/10 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {error && <p className="mb-2 text-sm text-red-700">{error}</p>}
        {t.blocked ? (
          <p className="text-center text-sm text-neutral-600">{t.i_blocked ? "Vous avez bloqué ce membre." : "Vous ne pouvez plus écrire à ce membre."}</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="mx-auto flex max-w-2xl items-end gap-2">
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) send(f); }} />
            <button type="button" onClick={() => file.current?.click()} className="h-11 w-11 shrink-0 rounded-full bg-neutral-100 text-lg" aria-label="Photo">📷</button>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} maxLength={2000} placeholder="Votre message…"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); send(); } }}
              className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border border-neutral-300 px-3 py-2.5" />
            <button disabled={busy || !body.trim()} className="h-11 shrink-0 rounded-full bg-brand px-4 font-semibold text-white disabled:opacity-40">Envoyer</button>
          </form>
        )}
      </div>
    </div>
  );
}
