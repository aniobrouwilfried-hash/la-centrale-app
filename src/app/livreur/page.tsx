"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Loading, Page, Pill, TopBar, LinkButton } from "@/components/ui";
import { LivreurDocs, docsComplete, docsOf } from "@/components/LivreurDocs";
import { HomeCheckBanner, PushCard } from "@/components/HomeCheck";
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { HOME_STATUS, LIVREUR_STATUS, fcfa } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { usePolling, useProfile } from "@/lib/session";
import type { Livreur, Order } from "@/lib/types";
import { loadScore, nextLevel, objectives, type Score } from "@/lib/score";

export default function LivreurHome() {
  const { profile, loading, signOut } = useProfile(["livreur"]);
  const [me, setMe] = useState<Livreur | null>(null);
  const [missions, setMissions] = useState<Order[]>([]);
  const [doneToday, setDoneToday] = useState(0);
  const [score, setScore] = useState<Score | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!profile) return;
    const sb = supabase();
    await sb.rpc("dispatch_tick");
    const [{ data: l }, { data: o }, { count }] = await Promise.all([
      sb.from("livreurs").select("*").eq("id", profile.id).single(),
      sb.from("orders").select("*").eq("livreur_id", profile.id).in("status", ["affectee", "acceptee", "collectee", "echec"]).order("assigned_at"),
      sb.from("orders").select("id", { count: "exact", head: true }).eq("livreur_id", profile.id).gte("delivered_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
    ]);
    setMe(l as Livreur);
    setMissions((o as Order[]) ?? []);
    setDoneToday(count ?? 0);
    setScore(await loadScore());
  }, [profile]);

  useEffect(() => { load(); }, [load]);
  usePolling(load, 20000, !!profile);

  async function toggle() {
    if (!me) return;
    setBusy(true); setError("");
    const { error } = await supabase().rpc("livreur_set_available", { p_available: !me.available });
    setBusy(false);
    if (error) return setError(errMsg(error));
    load();
  }

  if (loading || !profile || !me) return <><TopBar /><Loading /></>;
  const st = LIVREUR_STATUS[me.status];
  const nouvelles = missions.filter((m) => m.status === "affectee");

  return (
    <>
      <TopBar right={<button onClick={signOut} className="text-sm text-neutral-600">Déconnexion</button>} />
      <Page>
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-lg font-bold">{profile.full_name}</p>
            <p className="text-sm text-neutral-600">{me.badge_code} · {me.zone}</p>
          </div>
          <Pill tone={st.tone}>{st.label}</Pill>
        </Card>

        <HomeCheckBanner onAnswered={load} compact />
        <PushCard />

        {me.status !== "verifie" && (
          <Card className="space-y-3">
            {me.status === "en_attente" && <p>Votre dossier est en cours de vérification par LA CENTRALE. Vous recevrez des missions dès sa validation.</p>}
            {me.status === "complement" && <Alert tone="info">Complément demandé : {me.decision_note || "contactez votre coordinateur."}</Alert>}
            {(me.status === "suspendu" || me.status === "refuse") && <Alert>{me.decision_note || "Contactez LA CENTRALE pour en savoir plus."}</Alert>}
            {(me.status === "en_attente" || me.status === "complement") && (
              <div className="space-y-1 text-sm">
                <p className="font-semibold">Votre dossier</p>
                <p>{docsComplete(docsOf(me)) ? "✅" : "⬜"} Documents : photo, CNI recto et verso{["moto", "voiture", "tricycle"].includes(me.vehicle_type) ? ", permis" : ""}</p>
                <p>{me.home_status === "valide" ? "✅" : "⬜"} Domicile : <Link href="/livreur/domicile" className="underline">{(HOME_STATUS[me.home_status] ?? HOME_STATUS.a_declarer).label}</Link></p>
              </div>
            )}
            {(me.status === "en_attente" || me.status === "complement") && (!docsComplete(docsOf(me)) || me.status === "complement") && (
              <>
                <p className="font-semibold">Documents à envoyer</p>
                <LivreurDocs userId={me.id} have={docsOf(me)} force={me.status === "complement"} onDone={load} />
              </>
            )}
            {(me.status === "en_attente" || me.status === "complement") && me.home_status === "a_declarer" && (
              <LinkButton href="/livreur/domicile" variant="accent" className="w-full">Déclarer mon domicile</LinkButton>
            )}
          </Card>
        )}

        {me.status === "verifie" && (
          <Card className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">{me.available ? "En service" : "Hors service"}</p>
              <p className="text-sm text-neutral-600">{doneToday} livraison{doneToday > 1 ? "s" : ""} aujourd&apos;hui</p>
            </div>
            <Button onClick={toggle} busy={busy} variant={me.available ? "secondary" : "accent"}>
              {me.available ? "Passer hors service" : "Me mettre en service"}
            </Button>
          </Card>
        )}
        <Alert>{error}</Alert>

        {nouvelles.length > 0 && (
          <div className="rounded-2xl bg-accent-light p-3 text-sm font-semibold text-amber-900">
            {nouvelles.length} nouvelle{nouvelles.length > 1 ? "s" : ""} mission{nouvelles.length > 1 ? "s" : ""} à accepter
          </div>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-bold">Mes missions</h2>
          {missions.length === 0 ? (
            <Empty>{me.status === "verifie" ? "Aucune mission en cours. Restez en service pour en recevoir." : "Les missions apparaîtront ici après la vérification."}</Empty>
          ) : missions.map((m) => (
            <Link key={m.id} href={`/livreur/mission/${m.id}`} className="block">
              <Card className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{m.ref}</span>
                  <OrderStatusPill status={m.status} />
                </div>
                <p className="text-sm text-neutral-700">{m.zone} · {m.address || "adresse à confirmer"}</p>
                <p className="text-sm text-neutral-600">{m.slot} · gain {fcfa(m.livreur_amount)}{m.amount_to_collect > 0 ? ` · à encaisser ${fcfa(m.amount_to_collect)}` : ""}</p>
              </Card>
            </Link>
          ))}
        </section>

        {score && (() => {
          const next = nextLevel(score.total);
          const goal = objectives(score)[0];
          return (
            <Link href="/livreur/score" className="block">
              <Card className="space-y-1">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">Mon score qualité</p>
                  <p className="text-lg font-bold text-brand">{score.total}<span className="text-sm text-neutral-400">/100</span> · {score.level}</p>
                </div>
                <div className="h-2 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-brand" style={{ width: `${score.total}%` }} /></div>
                <p className="text-xs text-neutral-600">
                  {next ? `${next.min - score.total} pts pour ${next.name}. ` : ""}{goal ? `Prochain objectif : ${goal.title} (${goal.gain}).` : ""} Plus votre score est haut, plus vous recevez de missions.
                </p>
              </Card>
            </Link>
          );
        })()}

        <div className="grid grid-cols-2 gap-2">
          <LinkButton href="/livreur/badge" variant="secondary" className="text-sm">Mon badge</LinkButton>
          <LinkButton href="/livreur/gains" variant="secondary" className="text-sm">Mes gains</LinkButton>
          <LinkButton href="/livreur/formation" variant="secondary" className="text-sm">Formation</LinkButton>
          {me.status === "verifie"
            ? <LinkButton href="/livreur/communaute" variant="accent" className="text-sm">Communauté</LinkButton>
            : <span className="flex min-h-12 items-center justify-center rounded-xl bg-neutral-100 px-2 text-center text-xs text-neutral-500">Communauté après vérification</span>}
          <LinkButton href="/livreur/domicile" variant="secondary" className="text-sm">Mon domicile</LinkButton>
          <LinkButton href="/assistance" variant="secondary" className="text-sm">Assistance</LinkButton>
        </div>
      </Page>
    </>
  );
}
