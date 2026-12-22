"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, Page, Pill, TopBar } from "@/components/ui";
import { MODULES, MODULE_POINTS } from "@/lib/formation";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";

type Progress = { module_slug: string; best_score: number; total: number; passed: boolean };

export default function Formation() {
  const { profile } = useProfile(["livreur"]);
  const [prog, setProg] = useState<Record<string, Progress>>({});
  useEffect(() => {
    if (!profile) return;
    supabase().from("training_progress").select("*").eq("livreur_id", profile.id).then(({ data }) => {
      const m: Record<string, Progress> = {};
      for (const p of (data as Progress[]) ?? []) m[p.module_slug] = p;
      setProg(m);
    });
  }, [profile]);
  const done = MODULES.filter((m) => prog[m.slug]?.passed).length;
  return (
    <>
      <TopBar back="/livreur" title="Formation" />
      <Page>
        <Card>
          <p className="font-semibold">{done} module{done > 1 ? "s" : ""} validé{done > 1 ? "s" : ""} sur {MODULES.length}</p>
          <div className="mt-2 h-2 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-brand" style={{ width: `${(done / MODULES.length) * 100}%` }} /></div>
          <p className="mt-2 text-xs text-neutral-500">Chaque module se lit en quelques minutes et se valide avec un quiz (4 bonnes réponses sur 5). Les modules validés rapportent jusqu&apos;à 25 points de score qualité : une note de 5/5 rapporte tous les points du module.</p>
        </Card>
        {MODULES.map((m, i) => {
          const p = prog[m.slug];
          return (
            <Link key={m.slug} href={`/livreur/formation/${m.slug}`} className="block">
              <Card className="flex items-center justify-between gap-3">
                <div><p className="font-semibold">{i + 1}. {m.title}</p><p className="text-sm text-neutral-500">{m.minutes} min · {p?.passed ? `${Math.round((MODULE_POINTS[m.slug] ?? 0) * p.best_score / p.total * 10) / 10}/${MODULE_POINTS[m.slug]} pts gagnés` : `jusqu'à +${MODULE_POINTS[m.slug]} pts de score`}</p></div>
                {p?.passed ? <Pill tone="good">Validé</Pill> : p ? <Pill tone="warn">{p.best_score}/{p.total}</Pill> : <Pill tone="neutral">À faire</Pill>}
              </Card>
            </Link>
          );
        })}
      </Page>
    </>
  );
}
