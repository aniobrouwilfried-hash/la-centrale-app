"use client";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card, LinkButton, Page, TopBar } from "@/components/ui";
import { MODULES, MODULE_POINTS } from "@/lib/formation";
import { errMsg, supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";

export default function ModulePage() {
  const { slug } = useParams<{ slug: string }>();
  useProfile(["livreur"]);
  const m = MODULES.find((x) => x.slug === slug);
  const [step, setStep] = useState<"lire" | "quiz" | "resultat">("lire");
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<{ score: number; passed: boolean } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!m) return <><TopBar back="/livreur/formation" title="Formation" /><Page><Alert>Module introuvable.</Alert></Page></>;

  async function submit() {
    if (!m) return;
    if (answers.filter((a) => a != null).length < m.quiz.length) return setError("Répondez à toutes les questions.");
    const score = m.quiz.reduce((s, q, i) => s + (answers[i] === q.answer ? 1 : 0), 0);
    setBusy(true); setError("");
    const { data, error } = await supabase().rpc("training_submit", { p_module: m.slug, p_score: score, p_total: m.quiz.length });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setResult({ score, passed: !!data });
    setStep("resultat");
  }

  return (
    <>
      <TopBar back="/livreur/formation" title={m.title} />
      <Page>
        {step === "lire" && (
          <>
            <Card><p>{m.intro}</p></Card>
            {m.sections.map((s) => (
              <Card key={s.title} className="space-y-2">
                <p className="font-semibold text-brand">{s.title}</p>
                <ul className="list-disc space-y-1.5 pl-5 text-[15px]">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
              </Card>
            ))}
            <Button className="w-full" onClick={() => { setAnswers(Array(m.quiz.length).fill(null)); setStep("quiz"); }}>Passer le quiz</Button>
          </>
        )}

        {step === "quiz" && (
          <>
            {m.quiz.map((q, i) => (
              <Card key={q.q} className="space-y-2">
                <p className="font-semibold">{i + 1}. {q.q}</p>
                {q.choices.map((c, j) => (
                  <label key={c} className={`flex items-center gap-3 rounded-xl border p-3 ${answers[i] === j ? "border-brand bg-brand-light" : "border-neutral-200"}`}>
                    <input type="radio" name={`q${i}`} checked={answers[i] === j} onChange={() => setAnswers(answers.map((a, k) => (k === i ? j : a)))} className="h-5 w-5" />
                    <span>{c}</span>
                  </label>
                ))}
              </Card>
            ))}
            <Alert>{error}</Alert>
            <Button className="w-full" busy={busy} onClick={submit}>Valider mes réponses</Button>
          </>
        )}

        {step === "resultat" && result && (
          <>
            <Alert tone={result.passed ? "good" : "bad"}>
              {result.score}/{m.quiz.length} — {result.passed ? `Module validé. Bravo ! Votre meilleure note compte pour votre score qualité (jusqu'à ${MODULE_POINTS[m.slug] ?? 0} pts)${result.score < m.quiz.length ? " : visez 5/5 pour tous les points." : "."}` : "Pas encore validé : relisez le module et réessayez. Ce module peut rapporter jusqu'à " + (MODULE_POINTS[m.slug] ?? 0) + " pts."}
            </Alert>
            {m.quiz.map((q, i) => (
              <Card key={q.q} className="space-y-1 text-sm">
                <p className="font-semibold">{answers[i] === q.answer ? "✓" : "✗"} {q.q}</p>
                <p>Bonne réponse : {q.choices[q.answer]}</p>
                <p className="text-neutral-600">{q.why}</p>
              </Card>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setStep("lire")}>Relire</Button>
              <LinkButton href="/livreur/formation">Autres modules</LinkButton>
            </div>
          </>
        )}
      </Page>
    </>
  );
}
