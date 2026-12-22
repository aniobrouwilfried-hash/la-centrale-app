"use client";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Loading, Page, Pill, TopBar } from "@/components/ui";
import { HomeDeclare } from "@/components/HomeDeclare";
import { HomeCheckBanner, PushCard } from "@/components/HomeCheck";
import { HOME_CHECK_STATUS, HOME_STATUS, dateTime } from "@/lib/labels";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";
import type { Livreur } from "@/lib/types";

type Check = { id: string; due_at: string; status: string; distance_m: number | null };

export default function Domicile() {
  const { profile, loading } = useProfile(["livreur"]);
  const [me, setMe] = useState<Livreur | null>(null);
  const [home, setHome] = useState<{ campaign_at: string; validated_at: string | null } | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [rules, setRules] = useState({ start: "20:00", end: "22:30", window: 30, required: 3 });
  const [edit, setEdit] = useState(false);

  const load = useCallback(async () => {
    if (!profile) return;
    const sb = supabase();
    const [{ data: l }, { data: h }, { data: c }, { data: s }] = await Promise.all([
      sb.from("livreurs").select("*").eq("id", profile.id).single(),
      sb.from("livreur_homes").select("campaign_at, validated_at").eq("livreur_id", profile.id).maybeSingle(),
      sb.from("home_checks").select("id, due_at, status, distance_m").neq("status", "annule").order("due_at", { ascending: false }).limit(10),
      sb.from("settings").select("home_check_start, home_check_end, home_check_window_min, home_checks_required").eq("id", 1).maybeSingle(),
    ]);
    setMe(l as Livreur); setHome(h); setChecks((c as Check[]) ?? []);
    if (s) setRules({ start: s.home_check_start.slice(0, 5), end: s.home_check_end.slice(0, 5), window: s.home_check_window_min, required: s.home_checks_required });
  }, [profile]);
  useEffect(() => { load(); }, [load]);

  if (loading || !me) return <><TopBar back="/livreur" title="Mon domicile" /><Loading /></>;
  const st = (HOME_STATUS[me.home_status] ?? HOME_STATUS.a_declarer);
  const since = home ? checks.filter((c) => new Date(c.due_at) >= new Date(home.campaign_at)) : [];
  const ok = since.filter((c) => c.status === "reussi").length;

  return (
    <>
      <TopBar back="/livreur" title="Mon domicile" />
      <Page>
        <HomeCheckBanner onAnswered={load} />
        <Card className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">{me.commune ? `${me.commune} · ${me.quartier}` : "Domicile non déclaré"}</p>
            <Pill tone={st.tone}>{st.label}</Pill>
          </div>
          {me.home_status === "en_cours" && (
            <>
              <div className="flex gap-1">{Array.from({ length: rules.required }, (_, i) => i).map((i) => <div key={i} className={`h-2 flex-1 rounded-full ${i < ok ? "bg-brand" : "bg-neutral-200"}`} />)}</div>
              <p className="text-sm text-neutral-700">{ok} contrôle{ok > 1 ? "s" : ""} réussi{ok > 1 ? "s" : ""} sur {rules.required}. Les contrôles arrivent par surprise, un par soir, entre {rules.start} et {rules.end} (heure d&apos;Abidjan). Vous aurez {rules.window} minutes pour envoyer votre position depuis chez vous.</p>
            </>
          )}
          {me.home_status === "valide" && <p className="text-sm text-neutral-700">Vérifié le {home?.validated_at ? dateTime(home.validated_at) : ""}. Merci !</p>}
          {me.home_status === "a_revoir" && <Alert>Un contrôle a échoué ou trois ont été manqués. Contactez votre coordinateur : il peut relancer la vérification.</Alert>}
          {me.home_status === "a_declarer" && <p className="text-sm text-neutral-700">Déclarez votre domicile pour que votre dossier puisse être validé.</p>}
        </Card>

        <PushCard />

        {(me.home_status === "a_declarer" || edit) ? (
          <Card>
            <h2 className="mb-3 text-lg font-bold">{edit ? "Modifier mon domicile" : "Déclarer mon domicile"}</h2>
            {edit && <Alert tone="info">Après une modification, les trois contrôles recommencent à zéro.</Alert>}
            <HomeDeclare commune={me.commune} quartier={me.quartier} onDone={() => { setEdit(false); load(); }} />
          </Card>
        ) : me.home_status !== "a_revoir" && (
          <Button variant="secondary" className="w-full" onClick={() => setEdit(true)}>J&apos;ai déménagé : modifier mon domicile</Button>
        )}

        {checks.length > 0 && (
          <Card className="space-y-2">
            <h2 className="font-semibold">Contrôles passés</h2>
            {checks.map((c) => (
              <div key={c.id} className="flex items-center justify-between text-sm">
                <span>{dateTime(c.due_at)}{c.distance_m != null ? ` · ${c.distance_m} m` : ""}</span>
                <Pill tone={HOME_CHECK_STATUS[c.status].tone}>{HOME_CHECK_STATUS[c.status].label}</Pill>
              </div>
            ))}
          </Card>
        )}
        <p className="text-xs text-neutral-500">Votre position n&apos;est jamais suivie en continu : elle n&apos;est lue qu&apos;au moment où vous appuyez sur le bouton. Seule l&apos;équipe de vérification voit l&apos;adresse de votre domicile.</p>
      </Page>
    </>
  );
}
