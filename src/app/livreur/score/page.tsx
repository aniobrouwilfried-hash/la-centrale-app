"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, Loading, Page, Pill, TopBar } from "@/components/ui";
import { useProfile } from "@/lib/session";
import { HOW_TO, LEVELS, componentFact, loadScore, nextLevel, objectives, type Score } from "@/lib/score";

const LEVEL_TONE = { Bronze: "warn", Argent: "neutral", Or: "info", Platine: "brand" } as const;

export default function MonScore() {
  const { profile } = useProfile(["livreur"]);
  const [s, setS] = useState<Score | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string>("");

  useEffect(() => {
    if (!profile) return;
    loadScore().then((r) => (r ? setS(r) : setFailed(true)));
  }, [profile]);

  if (!s) return (<><TopBar back="/livreur" title="Mon score" /><Page>{failed ? <p className="text-sm text-neutral-500">Score indisponible pour le moment.</p> : <Loading />}</Page></>);
  const next = nextLevel(s.total);
  const goals = objectives(s);

  return (
    <>
      <TopBar back="/livreur" title="Mon score" />
      <Page>
        <Card className="text-center">
          <p className="text-sm text-neutral-500">Score qualité</p>
          <p className="text-5xl font-bold text-brand">{s.total}<span className="text-xl text-neutral-400">/100</span></p>
          <div className="mt-2"><Pill tone={LEVEL_TONE[s.level]}>Niveau {s.level}</Pill></div>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-neutral-100">
            <div className="bg-brand" style={{ width: `${s.total}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-neutral-400">{LEVELS.map((l) => <span key={l.name}>{l.name} {l.min}</span>)}</div>
          <p className="mt-2 text-sm">{next ? <>Encore <b>{next.min - s.total} point{next.min - s.total > 1 ? "s" : ""}</b> pour passer {next.name}.</> : "Niveau maximal atteint. Bravo !"}</p>
        </Card>

        <Card className="space-y-1 bg-brand/5">
          <p className="font-semibold">Pourquoi c&apos;est important</p>
          <p className="text-sm text-neutral-700">Les missions sont proposées en priorité aux livreurs les mieux placés : <b>même zone</b>, <b>peu de missions en cours</b>, puis <b>score qualité</b> (jusqu&apos;à 40 points du classement). Le temps écoulé depuis votre dernière mission compte aussi, pour que chacun travaille.</p>
        </Card>

        {goals.length > 0 && (
          <>
            <h2 className="font-semibold">Mes objectifs</h2>
            {goals.map((g) => {
              const body = (
                <Card className="flex items-center justify-between gap-3">
                  <p className="text-sm">{g.title}</p>
                  <Pill tone="good">{g.gain}</Pill>
                </Card>
              );
              return g.href ? <Link key={g.title} href={g.href} className="block">{body}</Link> : <div key={g.title}>{body}</div>;
            })}
          </>
        )}

        <h2 className="font-semibold">Le détail</h2>
        {s.components.map((c) => {
          const h = HOW_TO[c.key];
          return (
            <Card key={c.key} className="space-y-2">
              <button className="w-full text-left" onClick={() => setOpen(open === c.key ? "" : c.key)} aria-expanded={open === c.key}>
                <div className="flex items-center justify-between">
                  <p className="font-semibold">{c.label}</p>
                  <p className="text-sm font-semibold">{c.points}<span className="text-neutral-400">/{c.max}</span></p>
                </div>
                <div className="mt-1 h-2 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-brand" style={{ width: `${(c.points / c.max) * 100}%` }} /></div>
                <p className="mt-1 text-xs text-neutral-500">{componentFact(c)} · {open === c.key ? "masquer" : "comment progresser"}</p>
              </button>
              {open === c.key && (
                <div className="space-y-2 text-sm">
                  <p className="text-neutral-600">{h.why}</p>
                  {h.up.map((t) => <p key={t}>✅ {t}</p>)}
                  {h.down.map((t) => <p key={t}>⚠️ {t}</p>)}
                  {c.key === "formation" && c.detail && (
                    <ul className="divide-y divide-black/5 rounded-lg border border-black/5">
                      {c.detail.map((m) => (
                        <li key={m.slug}>
                          <Link href={`/livreur/formation/${m.slug}`} className="flex items-center justify-between px-3 py-2">
                            <span>{m.title}</span>
                            <span className={m.passed ? "font-semibold text-green-700" : "text-neutral-500"}>{m.points}/{m.max} pts</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Card>
          );
        })}
        <p className="text-xs text-neutral-500">Le score est recalculé à chaque action. Les critères sans historique démarrent à 70 % pour ne pas pénaliser les nouveaux livreurs.</p>
      </Page>
    </>
  );
}
