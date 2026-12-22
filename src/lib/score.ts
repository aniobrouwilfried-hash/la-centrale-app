"use client";
import { supabase } from "./supabase";

export type ScoreComponent = {
  key: "formation" | "fiabilite" | "avis" | "ponctualite" | "reactivite" | "finances" | "experience";
  label: string; points: number; max: number; new?: boolean;
  ok?: number; ko?: number; count?: number; avg?: number; on_time?: number; accepted?: number; refused?: number; delivered?: number;
  detail?: { slug: string; title: string; max: number; points: number; passed: boolean; best: number | null; total: number | null }[];
};
export type Score = { total: number; level: "Bronze" | "Argent" | "Or" | "Platine"; components: ScoreComponent[] };

export async function loadScore(livreurId?: string): Promise<Score | null> {
  const { data, error } = await supabase().rpc("livreur_score", livreurId ? { p_livreur: livreurId } : {});
  if (error || !data) return null;
  return data as Score;
}

export const LEVELS = [
  { name: "Bronze", min: 0 },
  { name: "Argent", min: 50 },
  { name: "Or", min: 70 },
  { name: "Platine", min: 85 },
] as const;

export function nextLevel(total: number) {
  return LEVELS.find((l) => l.min > total) ?? null;
}

/** Ce qui fait gagner ou perdre des points, critère par critère. */
export const HOW_TO: Record<ScoreComponent["key"], { why: string; up: string[]; down: string[] }> = {
  formation: {
    why: "Un livreur formé protège le colis, le client et lui-même.",
    up: ["Validez chaque module : la note au quiz compte (5/5 rapporte tous les points du module)."],
    down: ["Un module non validé ne rapporte rien. Vous pouvez repasser un quiz autant de fois que nécessaire."],
  },
  fiabilite: {
    why: "Les commerçants veulent que leurs colis arrivent du premier coup.",
    up: ["Appelez le client avant de partir pour confirmer qu'il est là.", "Vérifiez l'adresse et le repère avant d'accepter."],
    down: ["Chaque échec de livraison sur 30 jours fait baisser ce critère."],
  },
  avis: {
    why: "Après la livraison, le client note son livreur de 1 à 5 étoiles.",
    up: ["Présentez-vous, soyez poli, prévenez en cas de retard, remettez le colis en bon état."],
    down: ["Une note de 1 ou 2 étoiles ouvre aussi une réclamation examinée par l'équipe."],
  },
  ponctualite: {
    why: "Le client a choisi un créneau : il l'attend.",
    up: ["Livrez avant la fin du créneau choisi par le client."],
    down: ["Une livraison après la fin du créneau compte comme un retard."],
  },
  reactivite: {
    why: "Une mission sans réponse fait attendre le client et le commerçant.",
    up: ["Restez « en service » seulement quand vous pouvez vraiment livrer.", "Acceptez ou refusez vite : ne laissez pas le délai expirer."],
    down: ["Un refus ou une proposition laissée sans réponse fait baisser ce critère. Passez « hors service » si vous n'êtes pas disponible."],
  },
  finances: {
    why: "L'argent des commerçants doit leur revenir vite et en entier.",
    up: ["Déclarez chaque encaissement avec sa référence et reversez dans les 24 heures."],
    down: ["Un écart constaté par la finance ou un reversement après 24 heures fait baisser ce critère."],
  },
  experience: {
    why: "L'expérience compte, mais pèse peu face à la qualité.",
    up: ["1 point par tranche de 10 livraisons réussies, jusqu'à 5 points."],
    down: [],
  },
};

/** Résumé chiffré d'un critère, pour l'afficher sous la barre. */
export function componentFact(c: ScoreComponent): string {
  if (c.new && c.key !== "formation" && c.key !== "experience") return "Pas encore d'historique : 70 % des points par défaut.";
  switch (c.key) {
    case "formation": {
      const done = c.detail?.filter((d) => d.passed).length ?? 0;
      return `${done} module${done > 1 ? "s" : ""} validé${done > 1 ? "s" : ""} sur ${c.detail?.length ?? 5}`;
    }
    case "fiabilite": return `${c.ok} livrée${(c.ok ?? 0) > 1 ? "s" : ""}, ${c.ko} échec${(c.ko ?? 0) > 1 ? "s" : ""} sur 30 jours`;
    case "avis": return `${c.avg}/5 en moyenne sur ${c.count} avis (90 jours)`;
    case "ponctualite": return `${c.on_time} à l'heure sur ${c.count} livraisons avec créneau`;
    case "reactivite": return `${c.accepted} acceptée${(c.accepted ?? 0) > 1 ? "s" : ""}, ${c.refused} refusée${(c.refused ?? 0) > 1 ? "s" : ""} ou sans réponse`;
    case "finances": return `${c.ok} reversement${(c.ok ?? 0) > 1 ? "s" : ""} parfait${(c.ok ?? 0) > 1 ? "s" : ""} sur ${c.count} contrôlé${(c.count ?? 0) > 1 ? "s" : ""}`;
    case "experience": return `${c.delivered} livraison${(c.delivered ?? 0) > 1 ? "s" : ""} réussie${(c.delivered ?? 0) > 1 ? "s" : ""} au total`;
  }
}

/** Objectifs concrets proposés au livreur, du plus rentable au moins rentable. */
export function objectives(s: Score): { title: string; gain: string; href?: string }[] {
  const out: { title: string; gain: string; href?: string; weight: number }[] = [];
  const c = Object.fromEntries(s.components.map((x) => [x.key, x])) as Record<ScoreComponent["key"], ScoreComponent>;
  for (const m of c.formation.detail ?? []) {
    const left = Math.round((m.max - m.points) * 10) / 10;
    if (left > 0) out.push({
      title: m.passed ? `Repasser « ${m.title} » pour obtenir 5/5` : `Valider le module « ${m.title} »`,
      gain: `+${left} pt${left > 1 ? "s" : ""}`, href: `/livreur/formation/${m.slug}`, weight: left,
    });
  }
  if (c.reactivite.points < c.reactivite.max) out.push({ title: "Répondre à vos 5 prochaines propositions sans en laisser expirer", gain: "réactivité ↑", weight: c.reactivite.max - c.reactivite.points });
  if (c.ponctualite.points < c.ponctualite.max) out.push({ title: "Livrer vos 5 prochaines commandes dans le créneau du client", gain: "ponctualité ↑", weight: c.ponctualite.max - c.ponctualite.points });
  if (c.avis.points < c.avis.max) out.push({ title: "Obtenir des avis 5 étoiles : présentez-vous et prévenez le client avant d'arriver", gain: "avis ↑", weight: c.avis.max - c.avis.points });
  if (c.fiabilite.points < c.fiabilite.max) out.push({ title: "Enchaîner 10 livraisons sans échec", gain: "fiabilité ↑", weight: c.fiabilite.max - c.fiabilite.points });
  if (c.finances.points < c.finances.max) out.push({ title: "Reverser chaque encaissement dans les 24 heures, avec sa référence", gain: "rigueur ↑", weight: c.finances.max - c.finances.points });
  const d = c.experience.delivered ?? 0;
  if (c.experience.points < 5) out.push({ title: `Atteindre ${(Math.floor(d / 10) + 1) * 10} livraisons réussies (encore ${10 - (d % 10)})`, gain: "+1 pt", weight: 1 });
  return out.sort((a, b) => b.weight - a.weight).slice(0, 6).map(({ weight: _w, ...r }) => r);
}
